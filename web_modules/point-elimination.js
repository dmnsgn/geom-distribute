import fmix from "./fmix.js";

/** @module typedArrayReserve */
/**
* @typedef {Int8Array
*   | Uint8Array
*   | Uint8ClampedArray
*   | Int16Array
*   | Uint16Array
*   | Int32Array
*   | Uint32Array
*   | Float32Array
*   | Float64Array
*   | BigInt64Array
*   | BigUint64Array} TypedArray
*/
/**
* Typed array of at least `length` elements: `array` when long enough, a new
* array of the same type otherwise.
*
* @param {TypedArray} array
* @param {number} length
* @param {boolean} [copy=false] Copy the values of `array`.
* @param {number} [factor=1.5] Growth factor, above 1. Higher is faster and
*   uses more memory.
* @returns {TypedArray}
* @alias module:typedArrayReserve
* @see Cormen, T. H., Leiserson, C. E., Rivest, R. L., & Stein, C. (2009). Introduction to algorithms (3rd ed.), §17.4 Dynamic tables. MIT Press.
*/
function typedArrayReserve(array, length, copy = false, factor = 1.5) {
	if (array.length >= length) return array;
	const reserved = new array.constructor(Math.max(length, Math.ceil(array.length * factor)));
	if (copy) reserved.set(array);
	return reserved;
}

/** @module utils */
/**
* Squared distance between `a[i]` and `b[j]`.
*
* @param {ArrayLike<number>} a
* @param {number} i
* @param {ArrayLike<number>} b
* @param {number} j
* @param {number} dimension
* @returns {number}
*/
function avecDistanceSquared(a, i, b, j, dimension) {
	let sum = 0;
	for (let k = 0; k < dimension; k++) {
		const delta = a[i * dimension + k] - b[j * dimension + k];
		sum += delta * delta;
	}
	return sum;
}
/**
* Bounds of `count` points: the first ones, or those at `indices`. [0, 0] when
* empty.
*
* @param {Float64Array[]} bounds
* @param {ArrayLike<number>} points
* @param {number} dimension
* @param {number} count
* @param {ArrayLike<number>} [indices]
*/
function boundsFromPoints([min, max], points, dimension, count, indices) {
	if (!count) {
		min.fill(0);
		max.fill(0);
		return;
	}
	min.fill(Infinity);
	max.fill(-Infinity);
	for (let j = 0; j < count; j++) {
		const i = indices ? indices[j] : j;
		for (let k = 0; k < dimension; k++) {
			const value = points[i * dimension + k];
			if (value < min[k]) min[k] = value;
			if (value > max[k]) max[k] = value;
		}
	}
}
/**
* Clamp a box into bounds.
*
* @param {ArrayLike<number>} min
* @param {ArrayLike<number>} max
* @param {Float64Array[]} bounds
* @param {Float64Array} outMin
* @param {Float64Array} outMax
* @param {number} dimension
*/
function boundsClamp(min, max, [boundsMin, boundsMax], outMin, outMax, dimension) {
	for (let k = 0; k < dimension; k++) {
		outMin[k] = Math.min(Math.max(min[k], boundsMin[k]), boundsMax[k]);
		outMax[k] = Math.min(Math.max(max[k], boundsMin[k]), boundsMax[k]);
	}
}
const OUTSIDE = 0;
const INTERSECTS = 1;
const INSIDE = 2;
/**
* Overlap of the box at `offset` in `boxMin`/`boxMax` with [min, max].
*
* @param {ArrayLike<number>} boxMin
* @param {ArrayLike<number>} boxMax
* @param {number} offset
* @param {ArrayLike<number>} min
* @param {ArrayLike<number>} max
* @param {number} dimension
* @returns {number} `OUTSIDE`, `INTERSECTS` or `INSIDE`.
*/
function boundsOverlap(boxMin, boxMax, offset, min, max, dimension) {
	let result = 2;
	for (let k = 0; k < dimension; k++) {
		const lo = boxMin[offset + k];
		const hi = boxMax[offset + k];
		if (lo > max[k] || hi < min[k]) return 0;
		if (lo < min[k] || hi > max[k]) result = 1;
	}
	return result;
}

/** @module partition */
/** @typedef {ArrayLike<number>} Points */
/** @typedef {ArrayLike<number>} Position */
/** @typedef {ArrayLike<number>} Indices */
/** @typedef {Position[]} Bounds [min, max] corners. */
/**
* @callback NodeCallback
* @param {Float64Array} min Node min corner, reused between calls.
* @param {Float64Array} max Node max corner, reused between calls.
* @param {number} depth 0 for grid cells and tree roots.
* @param {number} count Number of points in the node.
*/
/**
* Shared interface and range queries of all structures. Subclasses implement
* `_build`, `_collect`, `queryNearest` and `forEachNode`.
*/
var Partition = class {
	/**
	* Number of components per point.
	*
	* @type {number}
	*/
	dimension;
	/**
	* Points of the last build.
	*
	* @type {Points}
	*/
	points = [];
	/**
	* Indices of the points of the last build, all points when undefined.
	*
	* @type {Indices | undefined}
	*/
	indices;
	/**
	* Number of points of the last build.
	*
	* @type {number}
	*/
	count = 0;
	/**
	* Bounds of the structure: the fixed bounds, or the points bounds of the last
	* build.
	*
	* @type {Float64Array[]}
	*/
	bounds;
	/**
	* Points tested against the query by the last query: a measure of the
	* structure efficiency.
	*
	* @type {number}
	*/
	candidateCount = 0;
	/**
	* Points collected by the current query, `candidateCount` of them. `out` is
	* only written at the end: clearing a plain array releases its storage.
	*
	* @type {Uint32Array}
	* @protected
	*/
	_candidates = /* @__PURE__ */ new Uint32Array(0);
	/** @type {Float64Array[] | undefined} */
	#fixedBounds;
	/** @type {Float64Array[]} */
	#dataBounds;
	#queryMin;
	#queryMax;
	/**
	* @param {object} [options]
	* @param {number} [options.dimension=3]
	* @param {Bounds} [options.bounds]
	*/
	constructor({ dimension = 3, bounds } = {}) {
		this.dimension = dimension;
		this.bounds = [new Float64Array(dimension), new Float64Array(dimension)];
		this.#dataBounds = [new Float64Array(dimension), new Float64Array(dimension)];
		if (bounds) this.#fixedBounds = bounds.map((corner) => Float64Array.from({ length: dimension }, (_, k) => corner[k]));
		this.#queryMin = new Float64Array(dimension);
		this.#queryMax = new Float64Array(dimension);
	}
	/**
	* Partition points. Buffers are reused across builds.
	*
	* @param {Points} points Flat array of point components, `dimension` per
	*   point. Kept by reference until the next build.
	* @param {Indices} [indices] Unique indices of the points to partition, all
	*   points when omitted. Kept by reference until the next build.
	* @returns {this}
	*/
	build(points, indices) {
		const { dimension } = this;
		this.points = points;
		this.indices = indices;
		this.count = indices ? indices.length : Math.floor(points.length / dimension);
		boundsFromPoints(this.#dataBounds, points, dimension, this.count, indices);
		const [min, max] = this.#fixedBounds ?? this.#dataBounds;
		this.bounds[0].set(min);
		this.bounds[1].set(max);
		this._candidates = typedArrayReserve(this._candidates, this.count);
		this._build();
		return this;
	}
	/**
	* Indices of the points within `radius` of `position`.
	*
	* @param {Position} position
	* @param {number} radius
	* @param {number[]} [out=[]] Overwritten and returned. Reuse it to avoid
	*   allocating.
	* @returns {number[]}
	*/
	queryRadius(position, radius, out = []) {
		this.candidateCount = 0;
		if (!this.count || radius < 0) {
			out.length = 0;
			return out;
		}
		this.#collectAround(position, radius);
		const { points, dimension, candidateCount } = this;
		const candidates = this._candidates;
		const radiusSquared = radius * radius;
		let length = 0;
		for (let j = 0; j < candidateCount; j++) {
			const i = candidates[j];
			if (avecDistanceSquared(points, i, position, 0, dimension) <= radiusSquared) out[length++] = i;
		}
		out.length = length;
		return out;
	}
	/**
	* Indices of the points inside an axis-aligned box, boundaries included.
	*
	* @param {Position} min
	* @param {Position} max
	* @param {number[]} [out=[]] Overwritten and returned. Reuse it to avoid
	*   allocating.
	* @returns {number[]}
	*/
	queryBox(min, max, out = []) {
		this.candidateCount = 0;
		const { dimension } = this;
		let empty = !this.count;
		for (let k = 0; k < dimension; k++) empty ||= min[k] > max[k];
		if (empty) {
			out.length = 0;
			return out;
		}
		boundsClamp(min, max, this.bounds, this.#queryMin, this.#queryMax, dimension);
		this._collect(this.#queryMin, this.#queryMax);
		const { points, candidateCount } = this;
		const candidates = this._candidates;
		let length = 0;
		for (let j = 0; j < candidateCount; j++) {
			const i = candidates[j];
			let inside = true;
			for (let k = 0; k < dimension && inside; k++) {
				const value = points[i * dimension + k];
				inside = value >= min[k] && value <= max[k];
			}
			if (inside) out[length++] = i;
		}
		out.length = length;
		return out;
	}
	/**
	* Indices of the `k` points nearest to `position`, sorted by distance.
	*
	* @abstract
	* @param {Position} position
	* @param {number} k
	* @param {number} [maxDistance=Infinity] Ignore points farther than this.
	* @param {number[]} [out=[]] Overwritten and returned. Reuse it to avoid
	*   allocating.
	* @returns {number[]}
	*/
	queryNearest(position, k, maxDistance = Infinity, out = []) {
		throw new Error("Not implemented");
	}
	/**
	* Visit every node of the structure: grid cells or tree nodes.
	*
	* @abstract
	* @param {NodeCallback} callback
	*/
	forEachNode(callback) {
		throw new Error("Not implemented");
	}
	/**
	* Whether bounds are fixed: points outside them may exist.
	*
	* @returns {boolean}
	* @protected
	*/
	get _hasFixedBounds() {
		return !!this.#fixedBounds;
	}
	/**
	* Prepare the structure for `this.points`, after `this.bounds` is set.
	*
	* @abstract
	* @protected
	*/
	_build() {
		throw new Error("Not implemented");
	}
	/**
	* Append the indices of the points in the cells or leaves intersecting a box
	* to `_candidates`, each once. The box is already clamped into
	* `this.bounds`.
	*
	* @abstract
	* @param {Float64Array} min
	* @param {Float64Array} max
	* @protected
	*/
	_collect(min, max) {
		throw new Error("Not implemented");
	}
	/**
	* @private
	* @param {Position} position
	* @param {number} radius
	*/
	#collectAround(position, radius) {
		const { dimension } = this;
		const queryMin = this.#queryMin;
		const queryMax = this.#queryMax;
		for (let k = 0; k < dimension; k++) {
			queryMin[k] = position[k] - radius;
			queryMax[k] = position[k] + radius;
		}
		boundsClamp(queryMin, queryMax, this.bounds, queryMin, queryMax, dimension);
		this._collect(queryMin, queryMax);
	}
};

/** @module nearest */
/**
* The `capacity` nearest points found by a query.
*
* @see Williams, J. W. J. (1964). Algorithm 232: Heapsort. Communications of the ACM, 7(6), 347–348. https://doi.org/10.1145/512274.3734138
*/
var Nearest = class {
	#distances = /* @__PURE__ */ new Float64Array(0);
	#indices = /* @__PURE__ */ new Uint32Array(0);
	#capacity = 0;
	#size = 0;
	/** @param {number} capacity */
	reset(capacity) {
		this.#distances = typedArrayReserve(this.#distances, capacity);
		this.#indices = typedArrayReserve(this.#indices, capacity);
		this.#capacity = capacity;
		this.#size = 0;
	}
	/**
	* Keep a point not farther than `bound`.
	*
	* @param {number} i
	* @param {number} distance Squared distance.
	* @param {number} bound Squared distance.
	* @returns {number} Updated bound: the farthest kept distance once full.
	*/
	push(i, distance, bound) {
		const distances = this.#distances;
		const indices = this.#indices;
		if (this.#size < this.#capacity) {
			let p = this.#size++;
			while (p > 0) {
				const parent = p - 1 >> 1;
				if (distances[parent] >= distance) break;
				distances[p] = distances[parent];
				indices[p] = indices[parent];
				p = parent;
			}
			distances[p] = distance;
			indices[p] = i;
		} else this.#siftDown(distance, i);
		return this.#size === this.#capacity ? distances[0] : bound;
	}
	/**
	* Move the kept points to `out`, nearest first.
	*
	* @param {number[]} out
	* @returns {number[]}
	*/
	drain(out) {
		out.length = this.#size;
		for (let j = this.#size - 1; j >= 0; j--) {
			out[j] = this.#indices[0];
			const last = --this.#size;
			if (last > 0) this.#siftDown(this.#distances[last], this.#indices[last]);
		}
		return out;
	}
	/**
	* Replace the root and restore the order.
	*
	* @private
	* @param {number} distance
	* @param {number} i
	*/
	#siftDown(distance, i) {
		const distances = this.#distances;
		const indices = this.#indices;
		const size = this.#size;
		let p = 0;
		let child = 1;
		while (child < size) {
			if (child + 1 < size && distances[child + 1] > distances[child]) child++;
			if (distances[child] <= distance) break;
			distances[p] = distances[child];
			indices[p] = indices[child];
			p = child;
			child = p * 2 + 1;
		}
		distances[p] = distance;
		indices[p] = i;
	}
};

/** @module grid */
/**
* Base class of grids of equal cells. Subclasses implement the cell hooks.
*
* @augments {Partition}
*/
var Grid = class extends Partition {
	/**
	* Cell edge length.
	*
	* @type {number}
	*/
	size = 1;
	#results = new Nearest();
	#center;
	#lo;
	#hi;
	/**
	* @param {object} [options]
	* @param {number} [options.dimension=3]
	* @param {import("./partition.js").Bounds} [options.bounds]
	*/
	constructor(options) {
		super(options);
		this.#center = new Float64Array(this.dimension);
		this.#lo = new Float64Array(this.dimension);
		this.#hi = new Float64Array(this.dimension);
	}
	/**
	* @param {Float64Array} min
	* @param {Float64Array} max
	* @protected
	*/
	_collect(min, max) {
		const lo = this.#lo;
		const hi = this.#hi;
		for (let k = 0; k < this.dimension; k++) {
			lo[k] = this._cell(min[k], k);
			hi[k] = this._cell(max[k], k);
		}
		this._beginQuery();
		if (this._overflows(lo, hi)) this._collectRemaining();
		else this._collectCells(lo, hi);
	}
	/**
	* Indices of the `k` points nearest to `position`, sorted by distance.
	*
	* @param {import("./partition.js").Position} position
	* @param {number} k
	* @param {number} [maxDistance=Infinity] Ignore points farther than this.
	* @param {number[]} [out=[]] Overwritten and returned. Reuse it to avoid
	*   allocating.
	* @returns {number[]}
	* @see Bentley, J. L., Weide, B. W., & Yao, A. C. (1980). Optimal expected-time algorithms for closest point problems. ACM Transactions on Mathematical Software, 6(4), 563–580. https://doi.org/10.1145/355921.355927 (spiral search)
	*/
	queryNearest(position, k, maxDistance = Infinity, out = []) {
		this.candidateCount = 0;
		if (!this.count || k < 1 || maxDistance < 0) {
			out.length = 0;
			return out;
		}
		const { dimension } = this;
		const results = this.#results;
		const center = this.#center;
		const lo = this.#lo;
		const hi = this.#hi;
		for (let a = 0; a < dimension; a++) center[a] = this._cell(position[a], a);
		let bound = maxDistance * maxDistance;
		results.reset(Math.min(Math.floor(k), this.count));
		this._beginQuery();
		for (let ring = this._firstRing(center);; ring++) {
			const start = this.candidateCount;
			for (let a = 0; a < dimension; a++) {
				lo[a] = center[a] - ring;
				hi[a] = center[a] + ring;
			}
			let complete = this._covers(lo, hi);
			if (this._overflows(lo, hi)) {
				this._collectRemaining();
				complete = true;
			} else this.#collectRing(ring);
			bound = this.#scanCandidates(position, start, bound);
			const reach = ring * this.size;
			if (complete || reach * reach >= bound) break;
		}
		return results.drain(out);
	}
	/**
	* Integer cell coordinate of a value along an axis.
	*
	* @abstract
	* @param {number} value
	* @param {number} k
	* @returns {number}
	* @protected
	*/
	_cell(value, k) {
		throw new Error("Not implemented");
	}
	/**
	* Append the points of the occupied cells in [lo, hi] to `_candidates`,
	* skipping cells already collected since `_beginQuery`.
	*
	* @abstract
	* @param {Float64Array} lo
	* @param {Float64Array} hi
	* @protected
	*/
	_collectCells(lo, hi) {
		throw new Error("Not implemented");
	}
	/**
	* Whether [lo, hi] holds every occupied cell.
	*
	* @abstract
	* @param {Float64Array} lo
	* @param {Float64Array} hi
	* @returns {boolean}
	* @protected
	*/
	_covers(lo, hi) {
		throw new Error("Not implemented");
	}
	/**
	* First ring around `center` holding occupied cells: inner rings are empty.
	*
	* @param {Float64Array} center
	* @returns {number}
	* @protected
	*/
	_firstRing(center) {
		return 0;
	}
	/**
	* Whether visiting [lo, hi] cell by cell costs more than visiting every
	* point.
	*
	* @param {Float64Array} lo
	* @param {Float64Array} hi
	* @returns {boolean}
	* @protected
	*/
	_overflows(lo, hi) {
		return false;
	}
	/**
	* Append the points not collected since `_beginQuery` to `_candidates`.
	*
	* @protected
	*/
	_collectRemaining() {
		throw new Error("Not implemented");
	}
	/**
	* Start a query: cells collected from now on are not collected twice.
	*
	* @protected
	*/
	_beginQuery() {}
	/**
	* Keep the candidates from `start` closer than `bound` among the nearest
	* found.
	*
	* @private
	* @param {import("./partition.js").Position} position
	* @param {number} start
	* @param {number} bound Squared distance.
	* @returns {number} Updated bound: the k-th squared distance once k points
	*   are found.
	*/
	#scanCandidates(position, start, bound) {
		const { points, dimension, candidateCount } = this;
		const results = this.#results;
		const candidates = this._candidates;
		for (let j = start; j < candidateCount; j++) {
			const i = candidates[j];
			const distance = avecDistanceSquared(points, i, position, 0, dimension);
			if (distance > bound) continue;
			bound = results.push(i, distance, bound);
		}
		return bound;
	}
	/**
	* Collect the cells at Chebyshev distance `ring` from the center cell, as
	* disjoint slabs: the slab of axis `a` holds the cells whose first axis at
	* distance `ring` is `a`.
	*
	* @private
	* @param {number} ring
	*/
	#collectRing(ring) {
		const { dimension } = this;
		const center = this.#center;
		const lo = this.#lo;
		const hi = this.#hi;
		if (ring === 0) {
			lo.set(center);
			hi.set(center);
			this._collectCells(lo, hi);
			return;
		}
		for (let a = 0; a < dimension; a++) for (let side = -1; side <= 1; side += 2) {
			for (let k = 0; k < dimension; k++) {
				const extent = k < a ? ring - 1 : ring;
				lo[k] = center[k] - extent;
				hi[k] = center[k] + extent;
			}
			lo[a] = hi[a] = center[a] + side * ring;
			this._collectCells(lo, hi);
		}
	}
};

/** @module cells */
/**
* Advance `cell` to the next integer coordinates in [lo, hi], first axis
* fastest.
*
* @param {Float64Array} cell
* @param {ArrayLike<number>} lo
* @param {ArrayLike<number>} hi
* @param {number} dimension
* @returns {boolean} False once every cell was visited.
*/
function nextCell(cell, lo, hi, dimension) {
	for (let k = 0; k < dimension; k++) {
		if (cell[k] < hi[k]) {
			cell[k]++;
			return true;
		}
		cell[k] = lo[k];
	}
	return false;
}
/**
* Intersect the cell range [lo, hi] with [rangeLo, rangeHi].
*
* @param {ArrayLike<number>} lo
* @param {ArrayLike<number>} hi
* @param {ArrayLike<number>} rangeLo
* @param {ArrayLike<number>} rangeHi
* @param {Float64Array} clippedLo
* @param {Float64Array} clippedHi
* @param {number} dimension
* @returns {boolean} False when empty.
*/
function clip(lo, hi, rangeLo, rangeHi, clippedLo, clippedHi, dimension) {
	for (let k = 0; k < dimension; k++) {
		clippedLo[k] = Math.max(lo[k], rangeLo[k]);
		clippedHi[k] = Math.min(hi[k], rangeHi[k]);
		if (clippedLo[k] > clippedHi[k]) return false;
	}
	return true;
}

/** @module sort */
/**
* Stable counting sort of positions [lo, hi) by key: key `c` ends up in
* `sorted[lo + starts[c]]` to `sorted[lo + starts[c + 1] - 1]`.
*
* @param {Uint32Array} keys Key of each position.
* @param {number} lo
* @param {number} hi Exclusive.
* @param {number} keyCount
* @param {Uint32Array} starts At least `keyCount + 1` elements, relative to
*   `lo`.
* @param {Uint32Array} sorted
* @param {ArrayLike<number>} [values] Sorted values, the positions themselves
*   if omitted.
* @see Knuth, D. E. (1998). The art of computer programming, vol. 3: Sorting and searching (2nd ed.), §5.2, Algorithm D (distribution counting). Addison-Wesley.
*/
function countingSort(keys, lo, hi, keyCount, starts, sorted, values) {
	starts.fill(0, 0, keyCount + 1);
	for (let i = lo; i < hi; i++) starts[keys[i] + 1]++;
	for (let c = 0; c < keyCount; c++) starts[c + 1] += starts[c];
	for (let i = lo; i < hi; i++) sorted[lo + starts[keys[i]]++] = values ? values[i] : i;
	for (let c = keyCount; c > 0; c--) starts[c] = starts[c - 1];
	starts[0] = 0;
}
const RADIX = 256;
const histogram = new Uint32Array(RADIX);

/** @module hashGrid */
const PRIMES = [
	73856093,
	19349663,
	83492791
];
/**
* @typedef {object} HashGridOptions
* @property {number} [dimension=3] Number of components per point.
* @property {number} [cellSize=1] Cell edge length. Match the usual query
*   radius.
* @property {number} [tableSize] Number of hash buckets, rounded up to a power
*   of two. Defaults to twice the number of points on each build.
*/
/**
* Unbounded grid of equal cells hashed into buckets. O(n) builds, memory
* independent of the extent.
*
* Best for sparse or unbounded points queried with a fixed radius.
*
* @augments {Grid}
* @see Teschner, M., Heidelberger, B., Müller, M., Pomeranets, D., & Gross, M. (2003). Optimized spatial hashing for collision detection of deformable objects. Proceedings of Vision, Modeling, Visualization (VMV), 47–54. https://matthias-research.github.io/pages/publications/tetraederCollision.pdf
* @see Müller, M. Ten Minute Physics, 11: Finding overlaps among thousands of objects blazing fast. https://matthias-research.github.io/pages/tenMinutePhysics/index.html (dense hash table filled by counting sort)
*/
var HashGrid = class extends Grid {
	/**
	* Number of hash buckets of the last build.
	*
	* @type {number}
	*/
	tableSize = 0;
	#tableSizeOption;
	#bucketOf = /* @__PURE__ */ new Uint32Array(0);
	#bucketStart = /* @__PURE__ */ new Uint32Array(0);
	#sorted = /* @__PURE__ */ new Uint32Array(0);
	#visited = /* @__PURE__ */ new Uint32Array(0);
	#stamp = 0;
	#occupiedLo;
	#occupiedHi;
	#lo;
	#hi;
	#cell;
	/** @param {HashGridOptions} [options] */
	constructor({ dimension = 3, cellSize = 1, tableSize } = {}) {
		super({ dimension });
		this.size = cellSize;
		this.#tableSizeOption = tableSize;
		this.#occupiedLo = new Float64Array(dimension);
		this.#occupiedHi = new Float64Array(dimension);
		this.#lo = new Float64Array(dimension);
		this.#hi = new Float64Array(dimension);
		this.#cell = new Float64Array(dimension);
	}
	/** @protected */
	_build() {
		const { points, indices, dimension, count } = this;
		const tableSize = 2 ** Math.ceil(Math.log2(Math.max(this.#tableSizeOption ?? count * 2, 1)));
		if (tableSize !== this.tableSize) {
			this.#visited = typedArrayReserve(this.#visited, tableSize);
			this.#visited.fill(0);
			this.#stamp = 0;
		}
		this.tableSize = tableSize;
		const [min, max] = this.bounds;
		for (let k = 0; k < dimension; k++) {
			this.#occupiedLo[k] = this._cell(min[k]);
			this.#occupiedHi[k] = this._cell(max[k]);
		}
		this.#bucketOf = typedArrayReserve(this.#bucketOf, count);
		this.#bucketStart = typedArrayReserve(this.#bucketStart, tableSize + 1);
		this.#sorted = typedArrayReserve(this.#sorted, count);
		const cell = this.#cell;
		for (let j = 0; j < count; j++) {
			const i = indices ? indices[j] : j;
			for (let k = 0; k < dimension; k++) cell[k] = this._cell(points[i * dimension + k]);
			this.#bucketOf[j] = this.#hash(cell);
		}
		countingSort(this.#bucketOf, 0, count, tableSize, this.#bucketStart, this.#sorted, indices);
	}
	/**
	* @param {number} value
	* @returns {number}
	* @protected
	*/
	_cell(value) {
		return Math.floor(value / this.size);
	}
	/** @protected */
	_beginQuery() {
		if (++this.#stamp < 2 ** 32) return;
		this.#visited.fill(0);
		this.#stamp = 1;
	}
	/**
	* @param {Float64Array} lo
	* @param {Float64Array} hi
	* @protected
	*/
	_collectCells(lo, hi) {
		if (!this.#clip(lo, hi)) return;
		const { dimension } = this;
		const clippedLo = this.#lo;
		const clippedHi = this.#hi;
		const cell = this.#cell;
		cell.set(clippedLo);
		do
			this.#collectBucket(this.#hash(cell));
		while (nextCell(cell, clippedLo, clippedHi, dimension));
	}
	/**
	* @param {Float64Array} center
	* @returns {number}
	* @protected
	*/
	_firstRing(center) {
		let ring = 0;
		for (let k = 0; k < this.dimension; k++) ring = Math.max(ring, this.#occupiedLo[k] - center[k], center[k] - this.#occupiedHi[k]);
		return ring;
	}
	/**
	* @param {Float64Array} lo
	* @param {Float64Array} hi
	* @returns {boolean}
	* @protected
	*/
	_overflows(lo, hi) {
		if (!this.#clip(lo, hi)) return false;
		let cellCount = 1;
		for (let k = 0; k < this.dimension; k++) cellCount *= this.#hi[k] - this.#lo[k] + 1;
		return cellCount >= this.tableSize;
	}
	/** @protected */
	_collectRemaining() {
		for (let bucket = 0; bucket < this.tableSize; bucket++) this.#collectBucket(bucket);
	}
	/**
	* @param {Float64Array} lo
	* @param {Float64Array} hi
	* @returns {boolean}
	* @protected
	*/
	_covers(lo, hi) {
		const { dimension } = this;
		const occupiedLo = this.#occupiedLo;
		const occupiedHi = this.#occupiedHi;
		return boundsOverlap(occupiedLo, occupiedHi, 0, lo, hi, dimension) === 2;
	}
	/**
	* Visit every non-empty cell. Allocates: meant for debugging and
	* visualisation.
	*
	* @param {import("./partition.js").NodeCallback} callback
	*/
	forEachNode(callback) {
		const { points, indices, dimension, count, size } = this;
		/** @type {Map<string, number[]>} */
		const cells = /* @__PURE__ */ new Map();
		for (let j = 0; j < count; j++) {
			const i = indices ? indices[j] : j;
			const cell = Array.from({ length: dimension }, (_, k) => this._cell(points[i * dimension + k]));
			const key = cell.join(",");
			const entry = cells.get(key);
			if (entry) entry[dimension]++;
			else cells.set(key, [...cell, 1]);
		}
		const min = new Float64Array(dimension);
		const max = new Float64Array(dimension);
		for (const entry of cells.values()) {
			for (let k = 0; k < dimension; k++) {
				min[k] = entry[k] * size;
				max[k] = min[k] + size;
			}
			callback(min, max, 0, entry[dimension]);
		}
	}
	/**
	* Intersect a cell range with the occupied cells into `#lo` and `#hi`.
	*
	* @private
	* @param {Float64Array} lo
	* @param {Float64Array} hi
	* @returns {boolean} False when empty.
	*/
	#clip(lo, hi) {
		return clip(lo, hi, this.#occupiedLo, this.#occupiedHi, this.#lo, this.#hi, this.dimension);
	}
	/**
	* @private
	* @param {number} bucket
	*/
	#collectBucket(bucket) {
		if (this.#visited[bucket] === this.#stamp) return;
		this.#visited[bucket] = this.#stamp;
		const candidates = this._candidates;
		let length = this.candidateCount;
		const end = this.#bucketStart[bucket + 1];
		for (let j = this.#bucketStart[bucket]; j < end; j++) candidates[length++] = this.#sorted[j];
		this.candidateCount = length;
	}
	/**
	* @private
	* @param {Float64Array} cell
	* @returns {number}
	*/
	#hash(cell) {
		let hash = 0;
		for (let k = 0; k < this.dimension; k++) hash ^= Math.imul(cell[k], PRIMES[k % PRIMES.length]);
		return fmix(hash) & this.tableSize - 1;
	}
};

/**
* @module domain
* @ignore
*/
const FLAT_EXTENT = 1e-9;
/** @typedef {Float64Array[]} Bounds [min, max] */
/**
* Size of each axis of bounds, 0 when empty.
*
* @param {Bounds} bounds
* @returns {number[]}
*/
const getExtents = ([min, max]) => Array.from(min, (value, k) => Math.max(0, max[k] - value));
/**
* @typedef {object} Domain
* @property {number} size Length, area or volume.
* @property {number} dimension
*/
/**
* Size and dimension of bounds, ignoring flat axes.
*
* @param {Bounds} bounds
* @returns {Domain}
*/
function boundingDomain(bounds) {
	const extents = getExtents(bounds);
	const maxExtent = Math.max(...extents);
	const axes = extents.filter((extent) => extent > maxExtent * FLAT_EXTENT);
	return {
		size: axes.length ? axes.reduce((size, extent) => size * extent, 1) : 0,
		dimension: Math.max(1, axes.length)
	};
}
/**
* Copy the components of a point.
*
* @param {ArrayLike<number>} points
* @param {number} dimension
* @param {number} i
* @param {Float64Array} out
* @returns {Float64Array}
*/
function getPoint(points, dimension, i, out) {
	for (let k = 0; k < dimension; k++) out[k] = points[i * dimension + k];
	return out;
}
/**
* Largest value of `scales` over a subset of points, 1 without scales.
*
* @param {ArrayLike<number> | undefined} scales
* @param {ArrayLike<number>} indices
* @returns {number}
*/
function maxScale(scales, indices) {
	if (!scales) return 1;
	let max = 0;
	for (const i of indices) max = Math.max(max, scales[i]);
	return max;
}
/**
* Scale of the distance between two points: the mean of their scales.
*
* @param {ArrayLike<number> | undefined} scales
* @param {number} i
* @param {number} j
* @returns {number}
*/
const pairScale = (scales, i, j) => scales ? (scales[i] + scales[j]) / 2 : 1;

/**
* @module heap
* @ignore
*/
/**
* @typedef {object} MaxHeap
* @property {function(): number} pop
* @property {function(number): void} decrease Restore the order after lowering
*   a weight.
*/
/**
* Indexed binary max heap of the indices of `weights`.
*
* Ties pop the highest index first so results are deterministic.
*
* @param {Float64Array} weights Only lowered by the caller before `decrease`.
* @returns {MaxHeap}
*/
function createMaxHeap(weights) {
	let size = weights.length;
	const heap = Uint32Array.from({ length: size }, (_, i) => i);
	const positions = Uint32Array.from(heap);
	const greater = (a, b) => weights[a] > weights[b] || weights[a] === weights[b] && a > b;
	const place = (p, i) => {
		heap[p] = i;
		positions[i] = p;
	};
	const siftDown = (p) => {
		const i = heap[p];
		for (;;) {
			const left = p * 2 + 1;
			if (left >= size) break;
			const right = left + 1;
			const child = right < size && greater(heap[right], heap[left]) ? right : left;
			if (!greater(heap[child], i)) break;
			place(p, heap[child]);
			p = child;
		}
		place(p, i);
	};
	for (let p = (size >> 1) - 1; p >= 0; p--) siftDown(p);
	return {
		pop() {
			const top = heap[0];
			size--;
			if (size > 0) {
				heap[0] = heap[size];
				siftDown(0);
			}
			return top;
		},
		decrease(i) {
			siftDown(positions[i]);
		}
	};
}

/**
* @module pointElimination
* @ignore
*/
/**
* Poisson disk radius of `count` points densely packed in a domain of
* `domainSize`: segments in 1D, hexagonal in 2D and face-centered cubic in 3D.
* Points are twice that apart.
*
* @param {number} domainSize Length, area or volume of the domain.
* @param {number} count
* @param {number} [domainDimension=3] From 1 to 3.
* @returns {number}
*/
function packingRadius(domainSize, count, domainDimension = 3) {
	if (count <= 0 || domainSize <= 0) return 0;
	if (domainDimension === 1) return domainSize / (2 * count);
	return domainDimension === 2 ? Math.sqrt(domainSize / (2 * Math.sqrt(3) * count)) : Math.cbrt(domainSize / (4 * Math.SQRT2 * count));
}

/**
* @module pointElimination
* @ignore
*/
const ALPHA = 8;
const BETA = .65;
const GAMMA = 1.5;
const WEIGHT_RESOLUTION = 2 ** 36;
const grow = (array) => {
	const grown = new array.constructor(array.length * 2);
	grown.set(array);
	return grown;
};
function eliminate(points, options, indices, count, radius) {
	const { dimension, scales, weightLimiting, positions } = options;
	const n = indices.length;
	if (count >= n) return {
		kept: Uint32Array.from(indices),
		removed: /* @__PURE__ */ new Uint32Array(0)
	};
	const diameter = 2 * radius;
	const minDiameter = weightLimiting ? diameter * (1 - (count / n) ** GAMMA) * BETA : 0;
	const localScales = scales && Float64Array.from(indices, (i) => scales[i]);
	const scaledDistance = (l, d) => localScales ? d / localScales[l] : d;
	const reach = (l) => localScales ? diameter * localScales[l] : diameter;
	const weightOf = (scaled) => scaled >= diameter ? 0 : Math.round((1 - Math.max(scaled, minDiameter) / diameter) ** ALPHA * WEIGHT_RESOLUTION);
	const weights = new Float64Array(n);
	const start = new Uint32Array(n + 1);
	let neighbors = new Uint32Array(n * 8);
	let neighborDistances = new Float64Array(n * 8);
	let edgeCount = 0;
	if (radius > 0) {
		const queryRadius = diameter * maxScale(scales, indices);
		const grid = new HashGrid({
			dimension,
			cellSize: queryRadius
		}).build(points, indices);
		const position = new Float64Array(dimension);
		const neighborIndices = [];
		for (let l = 0; l < n; l++) positions[indices[l]] = l;
		for (let l = 0; l < n; l++) {
			start[l] = edgeCount;
			const i = indices[l];
			grid.queryRadius(getPoint(points, dimension, i, position), queryRadius, neighborIndices);
			for (const j of neighborIndices) {
				if (j === i) continue;
				const m = positions[j];
				const d = Math.sqrt(avecDistanceSquared(points, i, points, j, dimension));
				if (d >= Math.max(reach(l), reach(m))) continue;
				weights[l] += weightOf(scaledDistance(l, d));
				const scaled = scaledDistance(m, d);
				if (scaled >= diameter) continue;
				if (edgeCount === neighbors.length) {
					neighbors = grow(neighbors);
					neighborDistances = grow(neighborDistances);
				}
				neighbors[edgeCount] = m;
				neighborDistances[edgeCount++] = scaled;
			}
		}
	}
	start[n] = edgeCount;
	const alive = new Uint8Array(n).fill(1);
	const heap = createMaxHeap(weights);
	const removed = new Uint32Array(n - count);
	for (let r = 0; r < removed.length; r++) {
		const l = heap.pop();
		removed[r] = indices[l];
		alive[l] = 0;
		for (let e = start[l]; e < start[l + 1]; e++) {
			const m = neighbors[e];
			if (!alive[m]) continue;
			weights[m] -= weightOf(neighborDistances[e]);
			heap.decrease(m);
		}
	}
	return {
		kept: indices.filter((_, l) => alive[l]),
		removed
	};
}
/**
* @typedef {object} EliminateToCountOptions
* @property {number} [dimension=3] Number of components per point, from 1 to 3.
* @property {number} [domainSize] Length, area or volume of the sampled domain.
*   Defaults to the points bounding box, ignoring flat axes. Set it for points
*   on a curve or surface, eg. the area of a mesh.
* @property {number} [domainDimension] Dimension of the sampled domain, from 1
*   to 3, eg. 2 for a surface in 3D. Defaults to the bounding box dimension, or
*   `dimension` when `domainSize` is set. Set with `domainSize`.
* @property {ArrayLike<number>} [scales] Per point spacing multiplier for
*   adaptive sampling, positive and finite. Normalize them so that the domain
*   mean of 1 / scale^domainDimension is 1.
* @property {boolean} [weightLimiting=true] Cap the weight of very close
*   neighbors.
* @property {boolean} [progressive=false] Order the output so that each prefix
*   is itself well distributed.
*/
/**
* Weighted sample elimination ([Yuksel
* 2015](http://www.cemyuksel.com/research/sampleelimination/)) to a Poisson
* disk distributed subset of `count` points.
*
* Use 3 to 5 times more input points than `count`: more barely improves quality
* while cost grows quadratically.
*
* @param {ArrayLike<number>} points Flat array of point components.
* @param {number} count
* @param {EliminateToCountOptions} [options={}]
* @returns {Uint32Array} Indices of the kept points, ascending unless
*   `progressive`.
*/
function eliminateToCount(points, count, options = {}) {
	const { dimension = 3, scales, weightLimiting = true, progressive = false } = options;
	const pointCount = Math.floor(points.length / dimension);
	const indices = Uint32Array.from({ length: pointCount }, (_, i) => i);
	const target = Math.max(0, Math.min(Math.floor(count), pointCount));
	const bounds = [new Float64Array(dimension), new Float64Array(dimension)];
	boundsFromPoints(bounds, points, dimension, pointCount);
	let { domainSize, domainDimension } = options;
	if (domainSize === void 0) {
		const domain = boundingDomain(bounds);
		domainSize = domain.size;
		domainDimension ??= domain.dimension;
	}
	domainDimension ??= dimension;
	const eliminateOptions = {
		dimension,
		scales,
		weightLimiting,
		positions: new Uint32Array(pointCount)
	};
	const radius = (c) => packingRadius(domainSize, c, domainDimension);
	const { kept } = eliminate(points, eliminateOptions, indices, target, radius(target));
	if (!progressive) return kept;
	const order = new Uint32Array(kept.length);
	let current = kept;
	let end = kept.length;
	while (current.length > 1) {
		const half = current.length >> 1;
		const result = eliminate(points, eliminateOptions, current, half, radius(half));
		for (let r = 0; r < result.removed.length; r++) order[end - 1 - r] = result.removed[r];
		end -= result.removed.length;
		current = result.kept;
	}
	order.set(current);
	return order;
}

/**
* @module pointElimination
* @ignore
*/
/**
* @typedef {object} EliminateByDistanceOptions
* @property {number} [dimension=3] Number of components per point, from 1 to 3.
* @property {ArrayLike<number>} [scales] Per point distance multiplier,
*   positive and finite: two points conflict below `distance` times the mean of
*   their scales.
* @property {ArrayLike<number>} [order] Indices in visiting order: earlier
*   points have priority. Points not listed are discarded. Defaults to the
*   index order.
*/
/**
* Greedy elimination: keeps each point, in order, not closer than `distance` to
* an already kept one. Every removed point of `order` conflicts with a kept
* point.
*
* @param {ArrayLike<number>} points Flat array of point components.
* @param {number} distance Minimum distance between kept points.
* @param {EliminateByDistanceOptions} [options={}]
* @returns {Uint32Array} Unique indices of the kept points, in visiting order.
*/
function eliminateByDistance(points, distance, options = {}) {
	const { dimension = 3, scales } = options;
	const pointCount = Math.floor(points.length / dimension);
	const order = options.order ?? Uint32Array.from({ length: pointCount }, (_, i) => i);
	const queryRadius = distance * maxScale(scales, order);
	const grid = distance > 0 ? new HashGrid({
		dimension,
		cellSize: queryRadius
	}).build(points, order) : null;
	const position = new Float64Array(dimension);
	const neighbors = [];
	const visited = new Uint8Array(pointCount);
	const kept = new Uint32Array(order.length);
	let keptCount = 0;
	for (let l = 0; l < order.length; l++) {
		const i = order[l];
		if (visited[i]) continue;
		visited[i] = 1;
		kept[keptCount++] = i;
		if (!grid) continue;
		grid.queryRadius(getPoint(points, dimension, i, position), queryRadius, neighbors);
		for (const j of neighbors) {
			if (visited[j]) continue;
			const minDistance = distance * pairScale(scales, i, j);
			if (avecDistanceSquared(points, i, points, j, dimension) < minDistance * minDistance) visited[j] = 1;
		}
	}
	return kept.slice(0, keptCount);
}

export { eliminateByDistance, eliminateToCount, packingRadius };