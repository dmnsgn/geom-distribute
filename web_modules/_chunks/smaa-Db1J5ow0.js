import { C as textureSamplerDeclaration, c as createBindingAllocator, n as fullscreenVertex, r as postProcessingStruct, s as bindingDeclaration, u as formatShader } from "./common-CWeAUxzR.js";

/** Round `value` up to the next multiple of `alignment`. */
const alignTo = (value, alignment) => Math.ceil(value / alignment) * alignment;
const isTypedArray = (data) => ArrayBuffer.isView(data) && !(data instanceof DataView);
/**
* Coerce buffer factory input into a typed array. Nested number arrays are
* flattened; plain arrays default to Float32Array (Uint16Array/Uint32Array for
* index data, based on the max value). Raw ArrayBuffers pass through as a byte
* view (Uint8Array) — the data is trusted to already be in the right format.
*/
function toTypedArray(data, { index = false } = {}) {
	if (isTypedArray(data)) return data;
	if (data instanceof ArrayBuffer) return new Uint8Array(data);
	const flat = Array.isArray(data[0]) ? data.flat() : data;
	if (index) return flat.some((value) => value > 65535) ? new Uint32Array(flat) : new Uint16Array(flat);
	return new Float32Array(flat);
}
const FLOAT16_FORMATS = /* @__PURE__ */ new Set([
	"r16float",
	"rg16float",
	"rgba16float"
]);
/**
* Coerce texture upload data to a typed array. Typed arrays pass through as
* trusted bytes — the required path for integer/unorm/snorm/packed formats. A
* plain number array is treated as float data and packed at the format's float
* precision: Float16Array for half-float formats, Float32Array otherwise.
*/
function toTextureData(data, format) {
	if (Array.isArray(data) && FLOAT16_FORMATS.has(format)) return new Float16Array(Array.isArray(data[0]) ? data.flat() : data);
	return toTypedArray(data);
}
/** Bytes per texel for formats supported by updateTexture/readTexture. */
const BYTES_PER_TEXEL = {
	r8unorm: 1,
	r8snorm: 1,
	r8uint: 1,
	r8sint: 1,
	rg8unorm: 2,
	rg8snorm: 2,
	rg8uint: 2,
	rg8sint: 2,
	r16float: 2,
	r16uint: 2,
	r16sint: 2,
	rg16float: 4,
	rg16uint: 4,
	rg16sint: 4,
	r32float: 4,
	r32uint: 4,
	r32sint: 4,
	rgba8unorm: 4,
	"rgba8unorm-srgb": 4,
	rgba8snorm: 4,
	rgba8uint: 4,
	rgba8sint: 4,
	bgra8unorm: 4,
	"bgra8unorm-srgb": 4,
	rgb9e5ufloat: 4,
	rgb10a2uint: 4,
	rgb10a2unorm: 4,
	rg11b10ufloat: 4,
	rg32float: 8,
	rg32uint: 8,
	rg32sint: 8,
	rgba16float: 8,
	rgba16uint: 8,
	rgba16sint: 8,
	rgba32float: 16,
	rgba32uint: 16,
	rgba32sint: 16
};
/**
* Bytes per texel for a supported texture format. Throws for
* unsupported/compressed formats — compressed data is measured in blocks, see
* {@link blockInfo}.
*/
function bytesPerTexel(format) {
	const bytes = BYTES_PER_TEXEL[format];
	if (!bytes) throw new Error(`pex-gpu: unsupported texture data format "${format}"`);
	return bytes;
}
const BLOCK_BYTES = {
	"bc1-rgba-unorm": 8,
	"bc1-rgba-unorm-srgb": 8,
	"bc2-rgba-unorm": 16,
	"bc2-rgba-unorm-srgb": 16,
	"bc3-rgba-unorm": 16,
	"bc3-rgba-unorm-srgb": 16,
	"bc4-r-unorm": 8,
	"bc4-r-snorm": 8,
	"bc5-rg-unorm": 16,
	"bc5-rg-snorm": 16,
	"bc6h-rgb-ufloat": 16,
	"bc6h-rgb-float": 16,
	"bc7-rgba-unorm": 16,
	"bc7-rgba-unorm-srgb": 16,
	"etc2-rgb8unorm": 8,
	"etc2-rgb8unorm-srgb": 8,
	"etc2-rgb8a1unorm": 8,
	"etc2-rgb8a1unorm-srgb": 8,
	"etc2-rgba8unorm": 16,
	"etc2-rgba8unorm-srgb": 16,
	"eac-r11unorm": 8,
	"eac-r11snorm": 8,
	"eac-rg11unorm": 16,
	"eac-rg11snorm": 16
};
const ASTC_BLOCK = /^astc-(\d+)x(\d+)-unorm(-srgb)?$/;
/**
* Block footprint of a compressed format, or `undefined` for uncompressed ones
* — which is also the test for "is this format block-compressed".
*/
function blockInfo(format) {
	const bytes = BLOCK_BYTES[format];
	if (bytes) return {
		width: 4,
		height: 4,
		bytes
	};
	const astc = ASTC_BLOCK.exec(format);
	return astc ? {
		width: Number(astc[1]),
		height: Number(astc[2]),
		bytes: 16
	} : void 0;
}
/** Whether `format` stores texels in compressed blocks. */
const isCompressedFormat = (format) => blockInfo(format) !== void 0;
/**
* Row pitch for a `writeTexture` of `width`x`height` texels. Compressed formats
* are measured in whole blocks, partial blocks at the edge counting as full
* ones. `queue.writeTexture` imposes no 256-byte row alignment (that is a
* `copyBufferToTexture` rule), so this is the tight pitch.
*/
function texelCopyLayout(format, width, height) {
	const block = blockInfo(format);
	if (!block) return {
		bytesPerRow: bytesPerTexel(format) * width,
		rowsPerImage: height
	};
	return {
		bytesPerRow: Math.ceil(width / block.width) * block.bytes,
		rowsPerImage: Math.ceil(height / block.height)
	};
}
/**
* Copy extent rounded up to whole blocks — the physical size a compressed
* subresource occupies, which copy extents must match even when the logical mip
* size is smaller. Identity for uncompressed formats.
*/
function physicalExtent(format, width, height) {
	const block = blockInfo(format);
	if (!block) return {
		width,
		height
	};
	return {
		width: Math.ceil(width / block.width) * block.width,
		height: Math.ceil(height / block.height) * block.height
	};
}
/** Compressed textures are allocated in whole blocks. */
function assertBlockAlignedSize(format, width, height) {
	const block = blockInfo(format);
	if (!block) return;
	if (width % block.width || height % block.height) throw new Error(`pex-gpu: "${format}" requires ${block.width}×${block.height} block-aligned dimensions, got ${width}×${height}`);
}
/** Compressed copies must start on a block boundary. */
function assertBlockAlignedOrigin(format, origin) {
	const block = blockInfo(format);
	if (!block) return;
	const [x = 0, y = 0] = Array.isArray(origin) ? origin : [origin.x ?? 0, origin.y ?? 0];
	if (x % block.width || y % block.height) throw new Error(`pex-gpu: "${format}" copies must start on a ${block.width}×${block.height} block boundary, got origin ${x},${y}`);
}

/**
* State shared between copies of pex-gpu loaded in the same realm.
*
* Module-scope caches (the context and commands WeakMaps, the id counters, the
* debug counters) are per-copy, so two copies on a page each build their own: a
* context created by one is unknown to the other, and the second silently
* allocates a duplicate ring allocator and canvas depth texture that the first
* one's dispose() can't reach. Holding them in a registry on `globalThis` under
* a well-known symbol lets copies find each other instead.
*
* Two layers, because sharing is only safe between copies that agree on the
* shape of what's shared:
*
* - The root is **frozen forever**: a counter and an object-to-number WeakMap,
*   which have no shape to disagree on. Ids live here rather than under a
*   schema because resources cross copies whatever their version — every
*   is-a-GpuBuffer check is structural — and two id spaces starting at 1 would
*   collide in the bind group cache. Never rename or repurpose its fields.
* - `schemas` partitions the structured state by {@link SCHEMA}. Copies that agree
*   share it; copies that don't stay isolated and throw on the first crossing
*   ({@link assertSchema}) instead of reading fields that aren't there.
*
* Per-realm, like `Symbol.for` itself: workers and iframes get their own
* registry, as they do their own GPUDevice.
*/
const ROOT = Symbol.for("pex-gpu");
const BRAND = Symbol.for("pex-gpu.schema");
/**
* Shape version of everything reachable from the `schemas` registry — not just
* its six values (`ContextState`, `CommandsState`, `DebugState`, `TimingState`,
* `MipmapPipelines`, `ShaderReflection`) but what they hold: `RingAllocator`,
* `FrameState`/`ActivePass`, the cached-pipeline records, the debug counters
* and timing pools, and `ShaderReflection` down to `StructLayout`, which
* `packStruct` writes against. Bump it in the same commit as any change to
* those.
*
* The edits that need it most are the ones that still typecheck on both sides:
* a field added to `CommandsState` that the other copy never flushes, or a
* `StructLayout` offset convention the other copy packs against.
*/
const SCHEMA = 4;
const globals = globalThis;
const existing = globals[ROOT];
const root = globals[ROOT] ??= {
	nextId: 1,
	objectIds: /* @__PURE__ */ new WeakMap(),
	schemas: /* @__PURE__ */ new Map()
};
if (existing) {
	const incompatible = [...existing.schemas.keys()].filter((s) => s !== 4);
	console.warn(incompatible.length ? `pex-gpu: incompatible copies loaded (state schema ${4} and ${incompatible.join(", ")}). Each keeps its own state and a context cannot cross between them. Deduplicate pex-gpu in your bundler or import map.` : `pex-gpu: multiple copies loaded (state schema ${4}). They share state, but the page ships pex-gpu more than once. Deduplicate it in your bundler or import map.`);
}
const registry = root.schemas.getOrInsertComputed(4, () => /* @__PURE__ */ new Map());
/**
* Get or create a process-wide singleton, shared with every loaded copy of
* pex-gpu that declares the same {@link SCHEMA}. `name` is its key in the
* registry and must be unique within the package.
*/
const shared = (name, factory) => registry.getOrInsertComputed(name, factory);
/**
* Ids for resources and for objects that carry none (GPUSampler,
* GPUTextureView, GPURenderBundle).
*/
const nextId = () => root.nextId++;
const objectId = (object) => root.objectIds.getOrInsertComputed(object, nextId);
/**
* Throw if an object was branded by a copy this one can't share state with.
* Unbranded objects pass: they predate branding, and the caller's own "unknown
* context" error says more than a guess would.
*/
function assertSchema(object) {
	const schema = object[BRAND];
	if (schema === void 0 || schema === 4) return;
	throw new Error(`pex-gpu: this context was created by a copy of pex-gpu with state schema ${schema}, but this copy is schema ${4} — incompatible versions are loaded on this page`);
}

/**
* Type guard for {@link GpuBuffer} resource objects (raw GPUBuffers also have a
* similar shape — discriminate on `id`).
*/
const isGpuBuffer = (value) => typeof value === "object" && value !== null && "id" in value && "buffer" in value;
/**
* Usage presets for {@link createBuffer}: common GPUBufferUsage flag
* combinations by name.
*/
const BUFFER_USAGE_PRESETS = {
	vertex: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
	index: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST,
	indirect: GPUBufferUsage.INDIRECT | GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
	uniform: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
	storage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
	"read-only-storage": GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
	upload: GPUBufferUsage.MAP_WRITE | GPUBufferUsage.COPY_SRC,
	readback: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
	"query-resolve": GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC
};
/**
* Coerce input to a typed array, additionally converting index data to one of
* the two WebGPU index formats: libraries like primitive-geometry hand out
* Uint8Array cells for small geometries, which uint16/uint32 draws misread. An
* explicit `indexFormat` is authoritative; otherwise it is derived from the
* data (uint32 when any index exceeds 65535). Raw ArrayBuffers are trusted to
* already contain data in the right format.
*/
function toBufferData(data, index, indexFormat) {
	const typed = toTypedArray(data, { index });
	if (!index || data instanceof ArrayBuffer) return typed;
	const values = typed;
	if ((indexFormat ?? (typed instanceof Uint32Array ? "uint32" : typed instanceof Uint16Array ? "uint16" : Array.prototype.some.call(values, (value) => value > 65535) ? "uint32" : "uint16")) === "uint32") return typed instanceof Uint32Array ? typed : new Uint32Array(values);
	return typed instanceof Uint16Array ? typed : new Uint16Array(values);
}
/**
* Create a GPU buffer.
*
* ```js
* const positions = gpu.createBuffer(ctx, {
*   usage: "vertex",
*   data: geometry.positions,
* });
* const indices = gpu.createBuffer(ctx, {
*   usage: "index",
*   data: geometry.cells,
* });
* ```
*/
function createBuffer(ctx, options) {
	const usage = typeof options.usage === "string" ? BUFFER_USAGE_PRESETS[options.usage] : options.usage;
	const index = (usage & GPUBufferUsage.INDEX) !== 0;
	const data = options.data === void 0 ? void 0 : toBufferData(options.data, index, options.indexFormat);
	const size = alignTo(Math.max(options.size ?? 0, data?.byteLength ?? 0), 4);
	if (size === 0) throw new Error("pex-gpu: createBuffer needs data or a size");
	const buffer = ctx.device.createBuffer({
		size,
		usage,
		...data && { mappedAtCreation: true },
		...options.label && { label: options.label }
	});
	if (data) {
		new Uint8Array(buffer.getMappedRange()).set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
		buffer.unmap();
	}
	const id = nextId();
	trackResource(ctx.device, "buffers", {
		id,
		...options.label && { label: options.label },
		usage: buffer.usage,
		bytes: size
	});
	debugLog(ctx.device, "resources", () => `createBuffer ${options.label ? `"${options.label}" ` : ""}${size} bytes`);
	let disposed = false;
	function dispose() {
		if (disposed) return;
		disposed = true;
		untrackResource(ctx.device, "buffers", id);
		buffer.destroy();
	}
	return {
		buffer,
		size,
		usage: buffer.usage,
		id,
		...data && { length: data.length },
		...index && { indexFormat: options.indexFormat ?? (data instanceof Uint32Array ? "uint32" : "uint16") },
		dispose,
		[Symbol.dispose]: dispose
	};
}
/**
* Upload data into an existing buffer.
*
* ```js
* gpu.updateBuffer(ctx, positions, newPositions);
* ```
*/
function updateBuffer(ctx, target, data, byteOffset = 0) {
	const typed = toBufferData(data, (target.usage & GPUBufferUsage.INDEX) !== 0, target.indexFormat);
	let bytes = new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength);
	if (bytes.byteLength % 4 !== 0) {
		const padded = new Uint8Array(alignTo(bytes.byteLength, 4));
		padded.set(bytes);
		bytes = padded;
	}
	ctx.device.queue.writeBuffer(target.buffer, byteOffset, bytes);
	if (byteOffset === 0 && target.length !== void 0) target.length = typed.length;
}

/**
* GPU timestamp measurement. Requires creating the context with
* `requiredFeatures: ["timestamp-query"]`.
*
* One query set plus a ring of readback buffers; `debug(ctx, { timing: true })`
* builds on the same object to time every pass automatically.
*
* ```js
* const query = gpu.createTimestampQuery(ctx);
* // pass descriptor: { ..., timestampWrites: query.timestampWrites }
* query.resolve(encoder);
* const timestamps = await query.read();
* if (timestamps)
*   console.log(`${Number(timestamps[1] - timestamps[0]) / 1e6} ms`);
* ```
*/
function createTimestampQuery(ctx, options = {}) {
	if (!ctx.device.features.has("timestamp-query")) throw new Error("pex-gpu: createTimestampQuery requires the \"timestamp-query\" feature; pass requiredFeatures: [\"timestamp-query\"] to createContext");
	const { count = 2, label = "pex-gpu timestamps" } = options;
	const buffering = Math.max(1, options.buffering ?? 1);
	const size = count * 8;
	const querySet = ctx.device.createQuerySet({
		label,
		type: "timestamp",
		count
	});
	const querySetId = nextId();
	trackResource(ctx.device, "querySets", {
		id: querySetId,
		label: querySet.label,
		type: "timestamp",
		count,
		bytes: size
	});
	const slots = [];
	for (let index = 0; index < buffering; index++) {
		const suffix = buffering > 1 ? ` ${index}` : "";
		const resolve = ctx.device.createBuffer({
			label: `${label} resolve${suffix}`,
			size,
			usage: BUFFER_USAGE_PRESETS["query-resolve"]
		});
		const read = ctx.device.createBuffer({
			label: `${label} read${suffix}`,
			size,
			usage: BUFFER_USAGE_PRESETS.readback
		});
		const resolveId = nextId();
		const readId = nextId();
		for (const [id, buffer] of [[resolveId, resolve], [readId, read]]) trackResource(ctx.device, "buffers", {
			id,
			label: buffer.label,
			usage: buffer.usage,
			bytes: size
		});
		slots.push({
			resolve,
			read,
			resolveId,
			readId,
			busy: false,
			count
		});
	}
	let armed = null;
	let mapping = 0;
	let disposed = false;
	function destroy() {
		untrackResource(ctx.device, "querySets", querySetId);
		querySet.destroy();
		for (const slot of slots) {
			untrackResource(ctx.device, "buffers", slot.resolveId);
			untrackResource(ctx.device, "buffers", slot.readId);
			slot.resolve.destroy();
			slot.read.destroy();
		}
	}
	function dispose() {
		if (disposed) return;
		disposed = true;
		if (!mapping) destroy();
	}
	return {
		querySet,
		count,
		timestampWrites: {
			querySet,
			beginningOfPassWriteIndex: 0,
			endOfPassWriteIndex: 1
		},
		resolve(encoder, resolveCount = count) {
			const slot = armed ?? slots.find((slot) => !slot.busy);
			if (!slot) return false;
			slot.busy = true;
			slot.count = resolveCount;
			armed = slot;
			encoder.resolveQuerySet(querySet, 0, resolveCount, slot.resolve, 0);
			encoder.copyBufferToBuffer(slot.resolve, 0, slot.read, 0, resolveCount * 8);
			return true;
		},
		async read() {
			const slot = armed;
			armed = null;
			if (!slot) return null;
			mapping++;
			try {
				await new Promise((resolve) => setTimeout(resolve, 0));
				await slot.read.mapAsync(GPUMapMode.READ);
				const timestamps = new BigInt64Array(slot.read.getMappedRange(0, slot.count * 8).slice(0));
				slot.read.unmap();
				return timestamps;
			} catch {
				return null;
			} finally {
				slot.busy = false;
				mapping--;
				if (disposed && !mapping) destroy();
			}
		},
		dispose,
		[Symbol.dispose]: dispose
	};
}

const RESOURCE_COUNTS_KEYS = [
	"buffers",
	"textures",
	"querySets",
	"samplers",
	"renderBundles"
];
const CACHE_COUNTS_KEYS = [
	"shaderReflections",
	"shaderModules",
	"renderPipelines",
	"computePipelines",
	"bindGroupLayouts",
	"pipelineLayouts",
	"bindGroups"
];
const createResourceCounts = () => ({
	alive: 0,
	created: 0,
	disposed: 0,
	bytes: 0
});
const createCacheCounts = () => ({
	created: 0,
	hits: 0,
	ms: 0
});
const createResourceCountsRecord = () => Object.fromEntries(RESOURCE_COUNTS_KEYS.map((key) => [key, createResourceCounts()]));
const createCacheCountsRecord = () => Object.fromEntries(CACHE_COUNTS_KEYS.map((key) => [key, createCacheCounts()]));
const createLiveResources = () => Object.fromEntries(RESOURCE_COUNTS_KEYS.map((key) => [key, /* @__PURE__ */ new Map()]));
const states = shared("debugState", () => /* @__PURE__ */ new WeakMap());
const state = (device) => states.getOrInsertComputed(device, () => ({
	counters: {
		lifetime: {
			...createResourceCountsRecord(),
			...createCacheCountsRecord()
		},
		frame: {
			renderPasses: 0,
			computePasses: 0,
			draws: 0,
			dispatches: 0,
			bundles: 0,
			uniformBytes: 0,
			...createCacheCountsRecord()
		}
	},
	live: createLiveResources(),
	log: false,
	groups: false,
	timing: false
}));
/**
* Live mutable counters for a device — incremented by the instrumented
* internals.
*/
const debugCounters = (device) => state(device).counters;
/**
* List a created resource and bump its type's lifetime counters. Takes
* ownership of `entry` and freezes it. Entries hold plain data, never the GPU
* handle: that would pin an undisposed resource that is otherwise unreachable,
* turning a recoverable leak into a permanent one.
*/
function trackResource(device, type, entry) {
	const { counters, live } = state(device);
	const counts = counters.lifetime[type];
	counts.created++;
	counts.alive++;
	counts.bytes += entry.bytes;
	Object.freeze(entry);
	live[type].set(entry.id, entry);
}
/** Drop a disposed resource. A second call for the same id is a no-op. */
function untrackResource(device, type, id) {
	const { counters, live } = state(device);
	const entry = live[type].get(id);
	if (!entry) return;
	live[type].delete(id);
	const counts = counters.lifetime[type];
	counts.alive--;
	counts.disposed++;
	counts.bytes -= entry.bytes;
}
const collected = new FinalizationRegistry(({ device, type, id }) => {
	const value = device.deref();
	if (value) untrackResource(value, type, id);
});
/**
* Like {@link trackResource}, for resources WebGPU reclaims with the JS object
* instead of a destroy() — samplers and render bundles, which own no dispose()
* to untrack them. Entries drop once `object` is collected.
*/
function trackCollectable(device, type, object, entry) {
	trackResource(device, type, entry);
	collected.register(object, {
		device: new WeakRef(device),
		type,
		id: entry.id
	});
}
/**
* Record a get-or-create cache lookup against both the lifetime and per-frame
* counters. `ms` is how long the miss took to produce its entry; null records a
* hit, which by definition produced nothing.
*/
function recordCacheAccess(device, key, ms) {
	const counters = debugCounters(device);
	const lifetime = counters.lifetime[key];
	const frame = counters.frame[key];
	if (ms === null) {
		lifetime.hits++;
		frame.hits++;
	} else {
		lifetime.created++;
		frame.created++;
		lifetime.ms += ms;
		frame.ms += ms;
	}
}
const resetCacheCounts = (cache) => {
	cache.created = 0;
	cache.hits = 0;
	cache.ms = 0;
};
/** Reset the per-frame counters; called by frame() at the start of each tick. */
function resetFrameCounters(device) {
	const frame = state(device).counters.frame;
	frame.renderPasses = 0;
	frame.computePasses = 0;
	frame.draws = 0;
	frame.dispatches = 0;
	frame.bundles = 0;
	frame.uniformBytes = 0;
	for (const key of CACHE_COUNTS_KEYS) resetCacheCounts(frame[key]);
}
/** Whether GPU debug groups should be emitted, per {@link debug}. */
const debugGroupsEnabled = (device) => states.get(device)?.groups ?? false;
/** Whether pass timing should be collected, per {@link debug}. */
const timingEnabled = (device) => states.get(device)?.timing ?? false;
/**
* Log a debug message when the level is enabled. The message is built lazily so
* disabled logging costs a WeakMap lookup.
*/
function debugLog(device, level, message) {
	const log = states.get(device)?.log;
	if (log === "commands" || log === level) console.debug(`pex-gpu: ${message()}`);
}
/** Two queries per pass; the spec caps a query set at 4096. */
const INITIAL_QUERIES = 256;
const MAX_QUERIES = 4096;
/**
* Readback buffers. Two frames may be in flight
* (`FrameOptions.maxFramesInFlight`) and a third is mapping, so three is what
* it takes to time every frame without ever waiting on one.
*/
const BUFFERING = 3;
/** Chrome's default timestamp bucket, in nanoseconds. */
const QUANTUM = 100000n;
const timingStates = shared("timingState", () => /* @__PURE__ */ new WeakMap());
const timingState = (ctx) => timingStates.getOrInsertComputed(ctx, () => ({
	query: null,
	capacity: INITIAL_QUERIES,
	frameIndex: -1,
	cursor: 0,
	needed: 0,
	passes: [],
	armed: null,
	dropped: 0,
	last: null
}));
/**
* Start a frame's timings: called by beginFrame. Grows the query set when the
* previous frame ran out of it — a set can't be resized, so the passes that
* overflowed went untimed and the next frame gets the bigger one.
*/
function resetFrameTiming(ctx) {
	if (!timingEnabled(ctx.device)) return;
	const timing = timingState(ctx);
	if (timing.needed > timing.capacity) {
		const capacity = Math.min(MAX_QUERIES, 2 ** Math.ceil(Math.log2(timing.needed)));
		if (capacity > timing.capacity) {
			timing.capacity = capacity;
			timing.query?.dispose();
			timing.query = null;
			debugLog(ctx.device, "resources", () => `pass timing query set grown to ${capacity} queries`);
		}
	}
	timing.frameIndex++;
	timing.cursor = 0;
	timing.needed = 0;
	timing.passes = [];
}
/**
* Claim a begin/end query pair for a pass being opened, and return the writes
* to put in its descriptor. Undefined when timing is off, when `userWrites`
* already claims the descriptor's single `timestampWrites` slot, or when the
* query set is full — the pass is still listed, with a null time.
*
* Render and compute timestamp writes are the same shape, so one return type
* serves both descriptors.
*/
function trackPassTiming(ctx, label, kind, userWrites) {
	if (!timingEnabled(ctx.device)) return;
	const timing = timingState(ctx);
	if (userWrites) {
		timing.passes.push({
			label,
			kind,
			query: null
		});
		return;
	}
	timing.needed += 2;
	const query = timing.query ??= createTimestampQuery(ctx, {
		label: "pex-gpu pass timings",
		count: timing.capacity,
		buffering: BUFFERING
	});
	if (timing.cursor + 2 > query.count) {
		timing.passes.push({
			label,
			kind,
			query: null
		});
		return;
	}
	const begin = timing.cursor;
	timing.cursor += 2;
	timing.passes.push({
		label,
		kind,
		query: begin
	});
	return {
		querySet: query.querySet,
		beginningOfPassWriteIndex: begin,
		endOfPassWriteIndex: begin + 1
	};
}
/**
* Encode this frame's query resolution: called by endFrame, after every pass
* has ended and before the encoder is finished.
*/
function resolveFrameTiming(ctx, encoder) {
	if (!timingEnabled(ctx.device)) return;
	const timing = timingState(ctx);
	if (!timing.query || timing.cursor === 0) return;
	if (!timing.query.resolve(encoder, timing.cursor)) {
		timing.dropped++;
		return;
	}
	timing.armed = {
		frameIndex: timing.frameIndex,
		passes: timing.passes,
		latency: null
	};
}
function buildTimings(timing, armed, timestamps) {
	let gpuTime = 0;
	let timed = 0;
	let quantized = true;
	const passes = armed.passes.map((pass, index) => {
		let ms = null;
		if (pass.query !== null) {
			const begin = timestamps[pass.query];
			const end = timestamps[pass.query + 1];
			if (begin > 0n && end > begin) {
				const ns = end - begin;
				quantized &&= ns % QUANTUM === 0n;
				ms = Number(ns) / 1e6;
				gpuTime += ms;
				timed++;
			}
		}
		return {
			index,
			label: pass.label,
			kind: pass.kind,
			ms
		};
	});
	return {
		frameIndex: armed.frameIndex,
		latency: armed.latency,
		gpuTime: timed ? gpuTime : null,
		passes,
		quantized: timed > 0 && quantized,
		dropped: timing.dropped
	};
}
/**
* Close a frame's timings: called by endFrame right after the queue submit,
* which is both when the resolved buffer may be mapped and when frame latency
* starts counting.
*/
function completeFrameTiming(ctx) {
	if (!timingEnabled(ctx.device)) return;
	const timing = timingState(ctx);
	const armed = timing.armed;
	timing.armed = null;
	if (!armed || !timing.query) return;
	const submittedAt = performance.now();
	ctx.device.queue.onSubmittedWorkDone().then(() => {
		armed.latency = performance.now() - submittedAt;
	}, () => {});
	timing.query.read().then((timestamps) => {
		if (timestamps) timing.last = buildTimings(timing, armed, timestamps);
	});
}

const DEPTH_STENCIL_TEXEL_BYTES = {
	stencil8: 1,
	depth16unorm: 2,
	depth24plus: 4,
	"depth24plus-stencil8": 5,
	depth32float: 4,
	"depth32float-stencil8": 5
};
/** Size of one texel in bytes, estimating formats absent from the upload table. */
function estimatedBytesPerTexel(format) {
	const depthStencilBytes = DEPTH_STENCIL_TEXEL_BYTES[format];
	if (depthStencilBytes !== void 0) return depthStencilBytes;
	try {
		return bytesPerTexel(format);
	} catch {
		return 4;
	}
}
/** Bytes one mip level occupies, compressed levels counted in whole blocks. */
function levelByteSize(format, width, height) {
	const block = blockInfo(format);
	if (!block) return width * height * estimatedBytesPerTexel(format);
	return Math.ceil(width / block.width) * Math.ceil(height / block.height) * block.bytes;
}
/**
* Estimated memory footprint of a texture, in bytes — from an existing
* {@link GpuTexture} or from a descriptor, so allocation can be budgeted before
* anything is created.
*
* An estimate, not a guarantee: depth/stencil texel sizes and any driver-side
* padding, alignment or metadata (HTILE, DCC, ...) are implementation-defined.
*/
function textureByteSize(descriptor) {
	const { width = 1, height = 1 } = descriptor;
	const layers = descriptor.depthOrArrayLayers ?? descriptor.depth ?? 1;
	const mipLevelCount = descriptor.mipLevelCount ?? 1;
	const sampleCount = descriptor.sampleCount ?? 1;
	const format = descriptor.format ?? "rgba8unorm";
	let bytes = 0;
	for (let level = 0; level < mipLevelCount; level++) bytes += levelByteSize(format, Math.max(1, width >> level), Math.max(1, height >> level)) * layers * sampleCount;
	return bytes;
}
const sourceSize = (source) => source instanceof HTMLVideoElement ? {
	width: source.videoWidth,
	height: source.videoHeight
} : source instanceof VideoFrame ? {
	width: source.codedWidth,
	height: source.codedHeight
} : {
	width: source.width,
	height: source.height
};
/**
* BufferData is raw bytes/numbers; anything else in the data union is an image
* source.
*/
const isImageData = (data) => Array.isArray(data) ? typeof data[0] === "object" && !Array.isArray(data[0]) : !ArrayBuffer.isView(data) && !(data instanceof ArrayBuffer);
/** Number of mip levels in a full chain for the given dimensions. */
const fullMipLevelCount = (width, height = 1) => 1 + Math.floor(Math.log2(Math.max(width, height)));
/** Type guard for {@link GpuTexture} resource objects. */
const isGpuTexture = (value) => typeof value === "object" && value !== null && "id" in value && "texture" in value;
const compressedMipmapsError = (format) => /* @__PURE__ */ new Error(`pex-gpu: cannot render mipmaps into compressed format "${format}"; supply a pre-computed chain as \`mipLevels\` instead`);
/**
* Create a texture. Initial contents can be raw data or image sources —
* dimensions, layer count and array view dimension are inferred from images.
*
* ```js
* const texture = gpu.createTexture(ctx, {
*   width: 2,
*   height: 1,
*   data: [255, 255, 255, 255, 0, 0, 0, 255],
* });
* const depth = gpu.createTexture(ctx, {
*   width,
*   height,
*   format: "depth24plus",
* });
* const photo = gpu.createTexture(ctx, {
*   data: image,
*   mipmap: true,
*   flipY: true,
* });
* const cubemap = gpu.createTexture(ctx, {
*   data: faces,
*   viewDimension: "cube",
* });
* const compressed = gpu.createTexture(ctx, {
*   width,
*   height,
*   format: "bc7-rgba-unorm",
*   mipLevels: levels,
* });
* ```
*/
function createTexture(ctx, options) {
	const images = options.data !== void 0 && isImageData(options.data) ? Array.isArray(options.data) ? options.data : [options.data] : void 0;
	const imageSize = images ? sourceSize(images[0]) : void 0;
	const format = options.format ?? "rgba8unorm";
	const width = options.width ?? imageSize?.width;
	if (width === void 0) throw new Error("pex-gpu: createTexture requires a width or image data to infer it from");
	const height = options.height ?? imageSize?.height ?? 1;
	const depthOrArrayLayers = options.depth ?? options.depthOrArrayLayers ?? (images && images.length > 1 ? images.length : 1);
	const mipLevelCount = options.mipLevelCount ?? options.mipLevels?.length ?? (options.mipmap ? fullMipLevelCount(width, height) : 1);
	const dimension = options.dimension ?? "2d";
	const viewDimension = options.viewDimension ?? (images && Array.isArray(options.data) ? "2d-array" : void 0) ?? (dimension === "2d" && depthOrArrayLayers > 1 ? "2d-array" : dimension);
	assertBlockAlignedSize(format, width, height);
	if (options.mipmap && options.mipLevels) throw new Error("pex-gpu: createTexture takes either mipLevels or mipmap, not both");
	if (options.mipmap && isCompressedFormat(format)) throw compressedMipmapsError(format);
	const texture = ctx.device.createTexture({
		size: {
			width,
			height,
			depthOrArrayLayers
		},
		format,
		mipLevelCount,
		sampleCount: options.sampleCount ?? 1,
		dimension,
		usage: options.usage ?? (isCompressedFormat(format) ? GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST : GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT),
		...options.label && { label: options.label }
	});
	const id = nextId();
	let disposed = false;
	function dispose() {
		if (disposed) return;
		disposed = true;
		untrackResource(ctx.device, "textures", id);
		texture.destroy();
	}
	const result = {
		texture,
		view: texture.createView({ dimension: viewDimension }),
		format,
		width,
		height,
		depthOrArrayLayers,
		mipLevelCount,
		sampleCount: options.sampleCount ?? 1,
		dimension,
		viewDimension,
		id,
		dispose,
		[Symbol.dispose]: dispose
	};
	const bytes = textureByteSize(result);
	trackResource(ctx.device, "textures", {
		id,
		...options.label && { label: options.label },
		usage: texture.usage,
		format,
		width,
		height,
		depthOrArrayLayers,
		mipLevelCount,
		sampleCount: result.sampleCount,
		dimension,
		bytes
	});
	debugLog(ctx.device, "resources", () => `createTexture ${options.label ? `"${options.label}" ` : ""}${width}×${height}${depthOrArrayLayers > 1 ? `×${depthOrArrayLayers}` : ""} ${format}, ~${bytes} bytes`);
	if (images) for (const [layer, image] of images.entries()) copyExternalImage(ctx, result, image, {
		origin: [
			0,
			0,
			layer
		],
		...options.flipY !== void 0 && { flipY: options.flipY },
		...options.premultipliedAlpha !== void 0 && { premultipliedAlpha: options.premultipliedAlpha },
		...options.colorSpace && { colorSpace: options.colorSpace }
	});
	else if (options.mipLevels) for (const [mipLevel, data] of options.mipLevels.entries()) updateTexture(ctx, result, data, { mipLevel });
	else if (options.data) updateTexture(ctx, result, options.data);
	if (options.mipmap) generateMipmaps(ctx, result);
	return result;
}
/**
* Upload raw data into a texture region. Float formats accept a plain number
* array (packed at the format's precision); integer, unorm, snorm and packed
* formats require a matching typed array — its bytes are uploaded as-is.
*
* ```js
* gpu.updateTexture(ctx, texture, pixels);
* gpu.updateTexture(ctx, cubemap, facePixels, {
*   origin: [0, 0, faceIndex],
* });
* ```
*/
function updateTexture(ctx, target, data, options = {}) {
	const mipLevel = options.mipLevel ?? 0;
	const width = options.width ?? Math.max(1, target.width >> mipLevel);
	const height = options.height ?? Math.max(1, target.height >> mipLevel);
	const typed = toTextureData(data, target.format);
	const origin = options.origin ?? [
		0,
		0,
		0
	];
	assertBlockAlignedOrigin(target.format, origin);
	const extent = physicalExtent(target.format, width, height);
	ctx.device.queue.writeTexture({
		texture: target.texture,
		mipLevel,
		origin
	}, typed, texelCopyLayout(target.format, width, height), {
		...extent,
		depthOrArrayLayers: options.depthOrArrayLayers ?? 1
	});
}
/** Copy an image, canvas or video frame into a texture. */
function copyExternalImage(ctx, target, source, options = {}) {
	const mipLevel = options.mipLevel ?? 0;
	const { width, height } = sourceSize(source);
	ctx.device.queue.copyExternalImageToTexture({
		source,
		flipY: options.flipY ?? false
	}, {
		texture: target.texture,
		mipLevel,
		origin: options.origin ?? [
			0,
			0,
			0
		],
		premultipliedAlpha: options.premultipliedAlpha ?? false,
		...options.colorSpace && { colorSpace: options.colorSpace }
	}, {
		width: options.width ?? Math.max(1, width >> mipLevel),
		height: options.height ?? Math.max(1, height >> mipLevel)
	});
}
const BLIT_WGSL = `
struct Out {
  @builtin(position) position: vec4<f32>,
  @location(0) uv: vec2<f32>,
}

@vertex
fn vertexMain(@builtin(vertex_index) index: u32) -> Out {
  // Fullscreen triangle from vertex_index alone — no vertex/index buffer needed.
  let uv = vec2<f32>(f32((index << 1u) & 2u), f32(index & 2u));
  return Out(vec4<f32>(uv * 2.0 - 1.0, 0.0, 1.0), vec2<f32>(uv.x, 1.0 - uv.y));
}

@group(0) @binding(0) var sourceSampler: sampler;
@group(0) @binding(1) var sourceTexture: texture_2d<f32>;

@fragment
fn fragmentMain(input: Out) -> @location(0) vec4<f32> {
  return textureSample(sourceTexture, sourceSampler, input.uv);
}
`;
const mipmapCache = shared("mipmapCache", () => /* @__PURE__ */ new WeakMap());
/**
* Generate the full mip chain of a 2D or 2D-array texture by downsampling each
* level with a linear-filtered blit.
*/
function generateMipmaps(ctx, target, options = {}) {
	if (target.mipLevelCount < 2) return;
	if (target.dimension === "3d") throw new Error("pex-gpu: generateMipmaps does not support 3D textures");
	if (isCompressedFormat(target.format)) throw compressedMipmapsError(target.format);
	const cache = mipmapCache.getOrInsertComputed(ctx.device, () => ({
		sampler: ctx.device.createSampler({
			minFilter: "linear",
			magFilter: "linear"
		}),
		pipelines: /* @__PURE__ */ new Map()
	}));
	const pipeline = cache.pipelines.getOrInsertComputed(target.format, () => {
		const module = ctx.pipelineCache.getShaderModule(BLIT_WGSL);
		return ctx.device.createRenderPipeline({
			label: `pex-gpu mipmap ${target.format}`,
			layout: "auto",
			vertex: {
				module,
				entryPoint: "vertexMain"
			},
			fragment: {
				module,
				entryPoint: "fragmentMain",
				targets: [{ format: target.format }]
			},
			primitive: { topology: "triangle-list" }
		});
	});
	const encoder = options.encoder ?? ctx.device.createCommandEncoder({ label: "pex-gpu mipmaps" });
	for (let layer = 0; layer < target.depthOrArrayLayers; layer++) for (let level = 1; level < target.mipLevelCount; level++) {
		const bindGroup = ctx.device.createBindGroup({
			layout: pipeline.getBindGroupLayout(0),
			entries: [{
				binding: 0,
				resource: cache.sampler
			}, {
				binding: 1,
				resource: target.texture.createView({
					dimension: "2d",
					baseMipLevel: level - 1,
					mipLevelCount: 1,
					baseArrayLayer: layer,
					arrayLayerCount: 1
				})
			}]
		});
		const pass = encoder.beginRenderPass({ colorAttachments: [{
			view: target.texture.createView({
				dimension: "2d",
				baseMipLevel: level,
				mipLevelCount: 1,
				baseArrayLayer: layer,
				arrayLayerCount: 1
			}),
			loadOp: "clear",
			storeOp: "store"
		}] });
		pass.setPipeline(pipeline);
		pass.setBindGroup(0, bindGroup);
		pass.draw(3);
		pass.end();
	}
	if (!options.encoder) ctx.device.queue.submit([encoder.finish()]);
}

var edges_wgsl_default = `// SMAA pass 1: edge detection. Writes the left/top edge pair, and discards
// where there is none: the stencil-like early out the reference relies on.
// Takes textures as parameters and declares no bindings.

override SMAA_THRESHOLD: f32 = 0.1;
override SMAA_DEPTH_THRESHOLD: f32 = 0.1 * SMAA_THRESHOLD;
override SMAA_LOCAL_CONTRAST_ADAPTATION_FACTOR: f32 = 2.0;

// Threshold to be used in the predication texture. Depends on its content.
override SMAA_PREDICATION_THRESHOLD: f32 = 0.01;
// How much to scale the global threshold when using predication. Range: [1, 5]
override SMAA_PREDICATION_SCALE: f32 = 2.0;
// How much to locally decrease the threshold. Range: [0, 1]
override SMAA_PREDICATION_STRENGTH: f32 = 0.4;

// Edge detection expects gamma-encoded color: sampling an \`-srgb\` texture
// decodes it to linear, so it has to be re-encoded before thresholding.
override SMAA_SRGB_INPUT: bool = false;

// Neighbor coordinates for the edge detection functions. Affine in texCoord,
// so they can be computed in the vertex stage and interpolated.
fn smaaEdgeDetectionOffsets(texCoord: vec2f, texelSize: vec2f) -> array<vec4f, 3> {
  return array<vec4f, 3>(
    texelSize.xyxy * vec4f(-1.0, 0.0, 0.0, -1.0) + texCoord.xyxy,
    texelSize.xyxy * vec4f(1.0, 0.0, 0.0, 1.0) + texCoord.xyxy,
    texelSize.xyxy * vec4f(-2.0, 0.0, 0.0, -2.0) + texCoord.xyxy
  );
}

fn smaaSampleColor(tex: texture_2d<f32>, texSampler: sampler, texCoord: vec2f) -> vec3f {
  let color = textureSampleLevel(tex, texSampler, texCoord, 0.0).rgb;
  if (!SMAA_SRGB_INPUT) {
    return color;
  }
  return select(
    color * 12.92,
    1.055 * pow(color, vec3f(1.0 / 2.4)) - 0.055,
    color >= vec3f(0.0031308)
  );
}

// Gathers current pixel, and the top-left neighbors.
fn smaaGatherNeighbours(
  tex: texture_depth_2d,
  texSampler: sampler,
  texCoord: vec2f,
  offset0: vec4f
) -> vec3f {
  return vec3f(
    textureSampleLevel(tex, texSampler, texCoord, 0),
    textureSampleLevel(tex, texSampler, offset0.xy, 0),
    textureSampleLevel(tex, texSampler, offset0.zw, 0)
  );
}

// Lowers the threshold where the predication texture has an edge, so the
// global threshold can be higher.
fn smaaCalculatePredicatedThreshold(
  predicationTex: texture_depth_2d,
  predicationSampler: sampler,
  texCoord: vec2f,
  offset0: vec4f
) -> vec2f {
  let neighbours = smaaGatherNeighbours(predicationTex, predicationSampler, texCoord, offset0);
  let delta = abs(neighbours.xx - neighbours.yz);
  let edges = step(vec2f(SMAA_PREDICATION_THRESHOLD), delta);
  return SMAA_PREDICATION_SCALE * SMAA_THRESHOLD * (1.0 - SMAA_PREDICATION_STRENGTH * edges);
}

// Threshold is vec2f(SMAA_THRESHOLD), or smaaCalculatePredicatedThreshold().
fn smaaLumaEdgeDetection(
  colorTex: texture_2d<f32>,
  colorSampler: sampler,
  texCoord: vec2f,
  offset0: vec4f,
  offset1: vec4f,
  offset2: vec4f,
  threshold: vec2f
) -> vec2f {
  let weights = vec3f(0.2126, 0.7152, 0.0722);
  let L = dot(smaaSampleColor(colorTex, colorSampler, texCoord), weights);

  let Lleft = dot(smaaSampleColor(colorTex, colorSampler, offset0.xy), weights);
  let Ltop = dot(smaaSampleColor(colorTex, colorSampler, offset0.zw), weights);

  var delta = vec4f(abs(L - vec2f(Lleft, Ltop)), 0.0, 0.0);
  var edges = step(threshold, delta.xy);

  if (dot(edges, vec2f(1.0)) == 0.0) {
    discard;
  }

  let Lright = dot(smaaSampleColor(colorTex, colorSampler, offset1.xy), weights);
  let Lbottom = dot(smaaSampleColor(colorTex, colorSampler, offset1.zw), weights);
  delta = vec4f(delta.xy, abs(L - vec2f(Lright, Lbottom)));

  // Maximum delta in the direct neighborhood
  var maxDelta = max(delta.xy, delta.zw);

  let Lleftleft = dot(smaaSampleColor(colorTex, colorSampler, offset2.xy), weights);
  let Ltoptop = dot(smaaSampleColor(colorTex, colorSampler, offset2.zw), weights);
  delta = vec4f(delta.xy, abs(vec2f(Lleft, Ltop) - vec2f(Lleftleft, Ltoptop)));

  maxDelta = max(maxDelta, delta.zw);
  let finalDelta = max(maxDelta.x, maxDelta.y);

  // Local contrast adaptation
  edges *= step(vec2f(finalDelta), SMAA_LOCAL_CONTRAST_ADAPTATION_FACTOR * delta.xy);

  return edges;
}

fn smaaColorDelta(a: vec3f, b: vec3f) -> f32 {
  let t = abs(a - b);
  return max(max(t.r, t.g), t.b);
}

// Threshold is vec2f(SMAA_THRESHOLD), or smaaCalculatePredicatedThreshold().
fn smaaColorEdgeDetection(
  colorTex: texture_2d<f32>,
  colorSampler: sampler,
  texCoord: vec2f,
  offset0: vec4f,
  offset1: vec4f,
  offset2: vec4f,
  threshold: vec2f
) -> vec2f {
  let C = smaaSampleColor(colorTex, colorSampler, texCoord);

  let Cleft = smaaSampleColor(colorTex, colorSampler, offset0.xy);
  let Ctop = smaaSampleColor(colorTex, colorSampler, offset0.zw);
  var delta = vec4f(smaaColorDelta(C, Cleft), smaaColorDelta(C, Ctop), 0.0, 0.0);

  var edges = step(threshold, delta.xy);

  if (dot(edges, vec2f(1.0)) == 0.0) {
    discard;
  }

  let Cright = smaaSampleColor(colorTex, colorSampler, offset1.xy);
  let Cbottom = smaaSampleColor(colorTex, colorSampler, offset1.zw);
  delta = vec4f(delta.xy, smaaColorDelta(C, Cright), smaaColorDelta(C, Cbottom));

  var maxDelta = max(delta.xy, delta.zw);

  let Cleftleft = smaaSampleColor(colorTex, colorSampler, offset2.xy);
  let Ctoptop = smaaSampleColor(colorTex, colorSampler, offset2.zw);
  delta = vec4f(delta.xy, smaaColorDelta(C, Cleftleft), smaaColorDelta(C, Ctoptop));

  maxDelta = max(maxDelta, delta.zw);
  let finalDelta = max(maxDelta.x, maxDelta.y);

  edges *= step(vec2f(finalDelta), SMAA_LOCAL_CONTRAST_ADAPTATION_FACTOR * delta.xy);

  return edges;
}

fn smaaDepthEdgeDetection(
  depthTex: texture_depth_2d,
  depthSampler: sampler,
  texCoord: vec2f,
  offset0: vec4f
) -> vec2f {
  let neighbours = smaaGatherNeighbours(depthTex, depthSampler, texCoord, offset0);
  let delta = abs(neighbours.xx - neighbours.yz);
  let edges = step(vec2f(SMAA_DEPTH_THRESHOLD), delta);

  if (dot(edges, vec2f(1.0)) == 0.0) {
    discard;
  }

  return edges;
}
`;

var weights_wgsl_default = `// SMAA pass 2: blending weight calculation. Searches the edges texture for
// the distance to each line end, then looks up the precomputed coverage area.
// Takes textures as parameters and declares no bindings.

// Range: [0, 112]. The maximum line length perfectly handled is 4x this.
override SMAA_MAX_SEARCH_STEPS: i32 = 16;
// Range: [0, 20]. Diagonal searches step one pixel at a time.
override SMAA_MAX_SEARCH_STEPS_DIAG: i32 = 8;
// Range: [0, 100]
override SMAA_CORNER_ROUNDING: i32 = 25;
override SMAA_DISABLE_DIAG_DETECTION: bool = false;
override SMAA_DISABLE_CORNER_DETECTION: bool = false;

const SMAA_AREATEX_MAX_DISTANCE: f32 = 16.0;
const SMAA_AREATEX_MAX_DISTANCE_DIAG: f32 = 20.0;
const SMAA_AREATEX_PIXEL_SIZE: vec2f = 1.0 / vec2f(160.0, 560.0);
const SMAA_AREATEX_SUBTEX_SIZE: f32 = 1.0 / 7.0;
const SMAA_SEARCHTEX_SIZE: vec2f = vec2f(66.0, 33.0);
const SMAA_SEARCHTEX_PACKED_SIZE: vec2f = vec2f(64.0, 16.0);

// Search start coordinates, a quarter texel off so one bilinear fetch reads
// four edges (@PSEUDO_GATHER4), then where the searches end. Affine in
// texCoord, so they can be computed in the vertex stage and interpolated.
fn smaaBlendingWeightCalculationOffsets(texCoord: vec2f, texelSize: vec2f) -> array<vec4f, 3> {
  let offset0 = texelSize.xyxy * vec4f(-0.25, -0.125, 1.25, -0.125) + texCoord.xyxy;
  let offset1 = texelSize.xyxy * vec4f(-0.125, -0.25, -0.125, 1.25) + texCoord.xyxy;
  let offset2 = texelSize.xxyy * vec4f(-2.0, 2.0, -2.0, 2.0) * f32(SMAA_MAX_SEARCH_STEPS) +
    vec4f(offset0.xz, offset1.yw);
  return array<vec4f, 3>(offset0, offset1, offset2);
}

// HLSL's round() takes halves away from zero, WGSL's to even: the decoders
// below depend on the former, and only see positive values.
fn smaaRound(x: vec2f) -> vec2f {
  return floor(x + 0.5);
}

fn smaaSampleLevelZeroOffset(
  tex: texture_2d<f32>,
  texSampler: sampler,
  texelSize: vec2f,
  texCoord: vec2f,
  offset: vec2f
) -> vec4f {
  return textureSampleLevel(tex, texSampler, texCoord + offset * texelSize, 0.0);
}

// Decodes two binary values from a single bilinear-filtered fetch: taps at a
// 0.25 offset make the R and G edges land on distinguishable values
// (0.25 or 1.0, and 0.75 or 1.0).
fn smaaDecodeDiagBilinearAccess(e: vec2f) -> vec2f {
  return smaaRound(vec2f(e.r * abs(5.0 * e.r - 3.75), e.g));
}

fn smaaSearchDiag1(
  edgesTex: texture_2d<f32>,
  edgesSampler: sampler,
  texelSize: vec2f,
  texCoord: vec2f,
  dir: vec2f,
  e: ptr<function, vec2f>
) -> vec2f {
  var coord = vec4f(texCoord, -1.0, 1.0);
  let t = vec3f(texelSize, 1.0);
  while (coord.z < f32(SMAA_MAX_SEARCH_STEPS_DIAG - 1) && coord.w > 0.9) {
    coord = vec4f(t * vec3f(dir, 1.0) + coord.xyz, coord.w);
    *e = textureSampleLevel(edgesTex, edgesSampler, coord.xy, 0.0).rg;
    coord.w = dot(*e, vec2f(0.5));
  }
  return coord.zw;
}

fn smaaSearchDiag2(
  edgesTex: texture_2d<f32>,
  edgesSampler: sampler,
  texelSize: vec2f,
  texCoord: vec2f,
  dir: vec2f,
  e: ptr<function, vec2f>
) -> vec2f {
  // Offset by a quarter texel so both crossing edges come back in one
  // bilinear fetch (@SearchDiag2Optimization).
  var coord = vec4f(texCoord.x + 0.25 * texelSize.x, texCoord.y, -1.0, 1.0);
  let t = vec3f(texelSize, 1.0);
  while (coord.z < f32(SMAA_MAX_SEARCH_STEPS_DIAG - 1) && coord.w > 0.9) {
    coord = vec4f(t * vec3f(dir, 1.0) + coord.xyz, coord.w);
    *e = smaaDecodeDiagBilinearAccess(
      textureSampleLevel(edgesTex, edgesSampler, coord.xy, 0.0).rg
    );
    coord.w = dot(*e, vec2f(0.5));
  }
  return coord.zw;
}

// Area for a diagonal distance and crossing edges.
fn smaaAreaDiag(
  areaTex: texture_2d<f32>,
  areaSampler: sampler,
  dist: vec2f,
  e: vec2f,
  offset: f32
) -> vec2f {
  var texCoord = vec2f(SMAA_AREATEX_MAX_DISTANCE_DIAG) * e + dist;

  // Scale and bias to texel space
  texCoord = SMAA_AREATEX_PIXEL_SIZE * texCoord + 0.5 * SMAA_AREATEX_PIXEL_SIZE;
  // Diagonal areas live in the second half of the texture
  texCoord.x += 0.5;
  // Move to the subpixel offset's row
  texCoord.y += SMAA_AREATEX_SUBTEX_SIZE * offset;

  return textureSampleLevel(areaTex, areaSampler, texCoord, 0.0).rg;
}

fn smaaCalculateDiagWeights(
  edgesTex: texture_2d<f32>,
  edgesSampler: sampler,
  areaTex: texture_2d<f32>,
  areaSampler: sampler,
  texelSize: vec2f,
  texCoord: vec2f,
  e: vec2f,
  subsampleIndices: vec4f
) -> vec2f {
  var weights = vec2f(0.0);

  // Search for the line ends
  var d = vec4f(0.0);
  var end = vec2f(0.0);
  if (e.r > 0.0) {
    let search = smaaSearchDiag1(edgesTex, edgesSampler, texelSize, texCoord, vec2f(-1.0, 1.0), &end);
    d.x = search.x + f32(end.y > 0.9);
    d.z = search.y;
  }
  let search = smaaSearchDiag1(edgesTex, edgesSampler, texelSize, texCoord, vec2f(1.0, -1.0), &end);
  d.y = search.x;
  d.w = search.y;

  if (d.x + d.y > 2.0) { // d.x + d.y + 1 > 3
    // Fetch the crossing edges
    let coords = vec4f(-d.x + 0.25, d.x, d.y, -d.y - 0.25) * texelSize.xyxy + texCoord.xyxy;
    let c = vec4f(
      smaaSampleLevelZeroOffset(edgesTex, edgesSampler, texelSize, coords.xy, vec2f(-1.0, 0.0)).rg,
      smaaSampleLevelZeroOffset(edgesTex, edgesSampler, texelSize, coords.zw, vec2f(1.0, 0.0)).rg
    );
    let decoded = vec4f(smaaDecodeDiagBilinearAccess(c.xy), smaaDecodeDiagBilinearAccess(c.zw));

    // Merge the crossing edges at each side into a single value
    var cc = vec2f(2.0) * decoded.yw + decoded.xz;

    // Remove the crossing edge if the end of the line wasn't found
    cc = select(cc, vec2f(0.0), d.zw >= vec2f(0.9));

    weights += smaaAreaDiag(areaTex, areaSampler, d.xy, cc, subsampleIndices.z);
  }

  // Search for the line ends
  let search2 = smaaSearchDiag2(edgesTex, edgesSampler, texelSize, texCoord, vec2f(-1.0, -1.0), &end);
  d.x = search2.x;
  d.z = search2.y;
  if (smaaSampleLevelZeroOffset(edgesTex, edgesSampler, texelSize, texCoord, vec2f(1.0, 0.0)).r > 0.0) {
    let search3 = smaaSearchDiag2(edgesTex, edgesSampler, texelSize, texCoord, vec2f(1.0, 1.0), &end);
    d.y = search3.x + f32(end.y > 0.9);
    d.w = search3.y;
  } else {
    d.y = 0.0;
    d.w = 0.0;
  }

  if (d.x + d.y > 2.0) { // d.x + d.y + 1 > 3
    // Fetch the crossing edges
    let coords = vec4f(-d.x, -d.x, d.y, d.y) * texelSize.xyxy + texCoord.xyxy;
    let c = vec4f(
      smaaSampleLevelZeroOffset(edgesTex, edgesSampler, texelSize, coords.xy, vec2f(-1.0, 0.0)).g,
      smaaSampleLevelZeroOffset(edgesTex, edgesSampler, texelSize, coords.xy, vec2f(0.0, -1.0)).r,
      smaaSampleLevelZeroOffset(edgesTex, edgesSampler, texelSize, coords.zw, vec2f(1.0, 0.0)).gr
    );
    var cc = vec2f(2.0) * c.xz + c.yw;

    // Remove the crossing edge if the end of the line wasn't found
    cc = select(cc, vec2f(0.0), d.zw >= vec2f(0.9));

    weights += smaaAreaDiag(areaTex, areaSampler, d.xy, cc, subsampleIndices.w).gr;
  }

  return weights;
}

// How much length to add in the last step of a search: takes the bilinearly
// interpolated edge (@PSEUDO_GATHER4) and adds 0, 1 or 2.
fn smaaSearchLength(
  searchTex: texture_2d<f32>,
  searchSampler: sampler,
  e: vec2f,
  offset: f32
) -> f32 {
  // The texture is flipped vertically, with left and right cases taking half
  // the space horizontally.
  var scale = SMAA_SEARCHTEX_SIZE * vec2f(0.5, -1.0);
  var bias = SMAA_SEARCHTEX_SIZE * vec2f(offset, 1.0);

  // Scale and bias to texel centers
  scale += vec2f(-1.0, 1.0);
  bias += vec2f(0.5, -0.5);

  // Pixel coordinates to texcoords (the texture is cropped, hence the packed size)
  scale /= SMAA_SEARCHTEX_PACKED_SIZE;
  bias /= SMAA_SEARCHTEX_PACKED_SIZE;

  return textureSampleLevel(searchTex, searchSampler, scale * e + bias, 0.0).r;
}

// The search coordinates are offset by (-0.25, -0.125) in the vertex stage to
// sample between edges, fetching four in a row. Different offsets in each
// direction disambiguate which of them are active (@PSEUDO_GATHER4).
fn smaaSearchXLeft(
  edgesTex: texture_2d<f32>,
  edgesSampler: sampler,
  searchTex: texture_2d<f32>,
  searchSampler: sampler,
  texelSize: vec2f,
  texCoordStart: vec2f,
  end: f32
) -> f32 {
  var texCoord = texCoordStart;
  var e = vec2f(0.0, 1.0);
  // Stop at an unactivated edge, or at a crossing edge breaking the line
  while (texCoord.x > end && e.g > 0.8281 && e.r == 0.0) {
    e = textureSampleLevel(edgesTex, edgesSampler, texCoord, 0.0).rg;
    texCoord -= vec2f(2.0, 0.0) * texelSize;
  }
  let offset = -(255.0 / 127.0) * smaaSearchLength(searchTex, searchSampler, e, 0.0) + 3.25;
  return texelSize.x * offset + texCoord.x;
}

fn smaaSearchXRight(
  edgesTex: texture_2d<f32>,
  edgesSampler: sampler,
  searchTex: texture_2d<f32>,
  searchSampler: sampler,
  texelSize: vec2f,
  texCoordStart: vec2f,
  end: f32
) -> f32 {
  var texCoord = texCoordStart;
  var e = vec2f(0.0, 1.0);
  while (texCoord.x < end && e.g > 0.8281 && e.r == 0.0) {
    e = textureSampleLevel(edgesTex, edgesSampler, texCoord, 0.0).rg;
    texCoord += vec2f(2.0, 0.0) * texelSize;
  }
  let offset = -(255.0 / 127.0) * smaaSearchLength(searchTex, searchSampler, e, 0.5) + 3.25;
  return -texelSize.x * offset + texCoord.x;
}

fn smaaSearchYUp(
  edgesTex: texture_2d<f32>,
  edgesSampler: sampler,
  searchTex: texture_2d<f32>,
  searchSampler: sampler,
  texelSize: vec2f,
  texCoordStart: vec2f,
  end: f32
) -> f32 {
  var texCoord = texCoordStart;
  var e = vec2f(1.0, 0.0);
  while (texCoord.y > end && e.r > 0.8281 && e.g == 0.0) {
    e = textureSampleLevel(edgesTex, edgesSampler, texCoord, 0.0).rg;
    texCoord -= vec2f(0.0, 2.0) * texelSize;
  }
  let offset = -(255.0 / 127.0) * smaaSearchLength(searchTex, searchSampler, e.gr, 0.0) + 3.25;
  return texelSize.y * offset + texCoord.y;
}

fn smaaSearchYDown(
  edgesTex: texture_2d<f32>,
  edgesSampler: sampler,
  searchTex: texture_2d<f32>,
  searchSampler: sampler,
  texelSize: vec2f,
  texCoordStart: vec2f,
  end: f32
) -> f32 {
  var texCoord = texCoordStart;
  var e = vec2f(1.0, 0.0);
  while (texCoord.y < end && e.r > 0.8281 && e.g == 0.0) {
    e = textureSampleLevel(edgesTex, edgesSampler, texCoord, 0.0).rg;
    texCoord += vec2f(0.0, 2.0) * texelSize;
  }
  let offset = -(255.0 / 127.0) * smaaSearchLength(searchTex, searchSampler, e.gr, 0.5) + 3.25;
  return -texelSize.y * offset + texCoord.y;
}

// The distance and both crossing edges are known: look up the area at each
// side of the current edge.
fn smaaArea(
  areaTex: texture_2d<f32>,
  areaSampler: sampler,
  dist: vec2f,
  e1: f32,
  e2: f32,
  offset: f32
) -> vec2f {
  // Rounding prevents precision errors of bilinear filtering
  var texCoord = vec2f(SMAA_AREATEX_MAX_DISTANCE) * smaaRound(4.0 * vec2f(e1, e2)) + dist;

  texCoord = SMAA_AREATEX_PIXEL_SIZE * texCoord + 0.5 * SMAA_AREATEX_PIXEL_SIZE;
  texCoord.y = SMAA_AREATEX_SUBTEX_SIZE * offset + texCoord.y;

  return textureSampleLevel(areaTex, areaSampler, texCoord, 0.0).rg;
}

fn smaaDetectHorizontalCornerPattern(
  edgesTex: texture_2d<f32>,
  edgesSampler: sampler,
  texelSize: vec2f,
  weights: vec2f,
  texCoord: vec4f,
  d: vec2f
) -> vec2f {
  if (SMAA_DISABLE_CORNER_DETECTION) {
    return weights;
  }

  let leftRight = step(d.xy, d.yx);
  // Reduce blending for pixels in the center of a line
  let rounding = (1.0 - f32(SMAA_CORNER_ROUNDING) / 100.0) * leftRight / (leftRight.x + leftRight.y);

  var factor = vec2f(1.0);
  factor.x -= rounding.x * smaaSampleLevelZeroOffset(edgesTex, edgesSampler, texelSize, texCoord.xy, vec2f(0.0, 1.0)).r;
  factor.x -= rounding.y * smaaSampleLevelZeroOffset(edgesTex, edgesSampler, texelSize, texCoord.zw, vec2f(1.0, 1.0)).r;
  factor.y -= rounding.x * smaaSampleLevelZeroOffset(edgesTex, edgesSampler, texelSize, texCoord.xy, vec2f(0.0, -2.0)).r;
  factor.y -= rounding.y * smaaSampleLevelZeroOffset(edgesTex, edgesSampler, texelSize, texCoord.zw, vec2f(1.0, -2.0)).r;

  return weights * saturate(factor);
}

fn smaaDetectVerticalCornerPattern(
  edgesTex: texture_2d<f32>,
  edgesSampler: sampler,
  texelSize: vec2f,
  weights: vec2f,
  texCoord: vec4f,
  d: vec2f
) -> vec2f {
  if (SMAA_DISABLE_CORNER_DETECTION) {
    return weights;
  }

  let leftRight = step(d.xy, d.yx);
  let rounding = (1.0 - f32(SMAA_CORNER_ROUNDING) / 100.0) * leftRight / (leftRight.x + leftRight.y);

  var factor = vec2f(1.0);
  factor.x -= rounding.x * smaaSampleLevelZeroOffset(edgesTex, edgesSampler, texelSize, texCoord.xy, vec2f(1.0, 0.0)).g;
  factor.x -= rounding.y * smaaSampleLevelZeroOffset(edgesTex, edgesSampler, texelSize, texCoord.zw, vec2f(1.0, 1.0)).g;
  factor.y -= rounding.x * smaaSampleLevelZeroOffset(edgesTex, edgesSampler, texelSize, texCoord.xy, vec2f(-2.0, 0.0)).g;
  factor.y -= rounding.y * smaaSampleLevelZeroOffset(edgesTex, edgesSampler, texelSize, texCoord.zw, vec2f(-2.0, 1.0)).g;

  return weights * saturate(factor);
}

// Subsample indices are zero for SMAA 1x, see @SUBSAMPLE_INDICES in SMAA.hlsl
// for the temporal and multisampled modes.
fn smaaBlendingWeightCalculation(
  edgesTex: texture_2d<f32>,
  edgesSampler: sampler,
  areaTex: texture_2d<f32>,
  areaSampler: sampler,
  searchTex: texture_2d<f32>,
  searchSampler: sampler,
  viewportSize: vec2f,
  texelSize: vec2f,
  texCoord: vec2f,
  pixCoord: vec2f,
  offset0: vec4f,
  offset1: vec4f,
  offset2: vec4f,
  subsampleIndices: vec4f
) -> vec4f {
  var weights = vec4f(0.0);
  var e = textureSampleLevel(edgesTex, edgesSampler, texCoord, 0.0).rg;

  if (e.g > 0.0) { // Edge at north
    if (!SMAA_DISABLE_DIAG_DETECTION) {
      // Diagonals have both north and west edges, so searching one boundary
      // is enough.
      weights = vec4f(
        smaaCalculateDiagWeights(edgesTex, edgesSampler, areaTex, areaSampler, texelSize, texCoord, e, subsampleIndices),
        weights.ba
      );
    }

    // Diagonals take priority: finding one skips horizontal/vertical processing.
    if (weights.r == -weights.g) { // weights.r + weights.g == 0.0
      // Distance to the left
      var coords = vec3f(
        smaaSearchXLeft(edgesTex, edgesSampler, searchTex, searchSampler, texelSize, offset0.xy, offset2.x),
        offset1.y, // offset1.y = texCoord.y - 0.25 * texelSize.y (@CROSSING_OFFSET)
        0.0
      );

      // Fetch the left crossing edges, two at a time using bilinear filtering.
      // Sampling at -0.25 (@CROSSING_OFFSET) discerns what value each edge has.
      let e1 = textureSampleLevel(edgesTex, edgesSampler, coords.xy, 0.0).r;

      // Distance to the right
      coords.z = smaaSearchXRight(edgesTex, edgesSampler, searchTex, searchSampler, texelSize, offset0.zw, offset2.y);

      // In pixel units, so the area texture's quadratic compression applies
      let d = abs(smaaRound(viewportSize.xx * coords.xz - pixCoord.xx));

      // Fetch the right crossing edges
      let e2 = smaaSampleLevelZeroOffset(edgesTex, edgesSampler, texelSize, coords.zy, vec2f(1.0, 0.0)).r;

      weights = vec4f(smaaArea(areaTex, areaSampler, sqrt(d), e1, e2, subsampleIndices.y), weights.ba);

      // Fix corners
      coords.y = texCoord.y;
      weights = vec4f(
        smaaDetectHorizontalCornerPattern(edgesTex, edgesSampler, texelSize, weights.rg, coords.xyzy, d),
        weights.ba
      );
    } else {
      e.r = 0.0; // Skip vertical processing
    }
  }

  if (e.r > 0.0) { // Edge at west
    // Distance to the top
    var coords = vec3f(
      offset0.x, // offset0.x = texCoord.x - 0.25 * texelSize.x
      smaaSearchYUp(edgesTex, edgesSampler, searchTex, searchSampler, texelSize, offset1.xy, offset2.z),
      0.0
    );

    // Fetch the top crossing edges
    let e1 = textureSampleLevel(edgesTex, edgesSampler, coords.xy, 0.0).g;

    // Distance to the bottom
    coords.z = smaaSearchYDown(edgesTex, edgesSampler, searchTex, searchSampler, texelSize, offset1.zw, offset2.w);

    let d = abs(smaaRound(viewportSize.yy * coords.yz - pixCoord.yy));

    // Fetch the bottom crossing edges
    let e2 = smaaSampleLevelZeroOffset(edgesTex, edgesSampler, texelSize, coords.xz, vec2f(0.0, 1.0)).g;

    weights = vec4f(weights.rg, smaaArea(areaTex, areaSampler, sqrt(d), e1, e2, subsampleIndices.x));

    // Fix corners
    coords.x = texCoord.x;
    weights = vec4f(
      weights.rg,
      smaaDetectVerticalCornerPattern(edgesTex, edgesSampler, texelSize, weights.ba, coords.xyxz, d)
    );
  }

  return weights;
}
`;

var blend_wgsl_default = `// SMAA pass 3: neighborhood blending. Mixes each pixel with the neighbor its
// blending weights point at, exploiting bilinear filtering to do it in one tap
// per direction. Takes textures as parameters and declares no bindings.
// Requires smaaDecodeVelocity(), eg. from the velocity chunk.

// Coordinates of the right and top neighbors' weights. Affine in texCoord, so
// they can be computed in the vertex stage and interpolated.
fn smaaNeighborhoodBlendingOffset(texCoord: vec2f, texelSize: vec2f) -> vec4f {
  return texelSize.xyxy * vec4f(1.0, 0.0, 0.0, 1.0) + texCoord.xyxy;
}

// Where to sample the color, and how much of each tap to take. Without any
// blending weight, it is the pixel itself at full weight.
struct SmaaBlendingTaps {
  coords: vec4f,
  weights: vec2f,
}

fn smaaNeighborhoodBlendingTaps(
  blendTex: texture_2d<f32>,
  blendSampler: sampler,
  texelSize: vec2f,
  texCoord: vec2f,
  offset: vec4f
) -> SmaaBlendingTaps {
  // Fetch the blending weights for the current pixel
  let bottomLeft = textureSampleLevel(blendTex, blendSampler, texCoord, 0.0);
  let a = vec4f(
    textureSampleLevel(blendTex, blendSampler, offset.xy, 0.0).a, // Right
    textureSampleLevel(blendTex, blendSampler, offset.zw, 0.0).g, // Top
    bottomLeft.z, // Left
    bottomLeft.x // Bottom
  );

  // Is there any blending weight with a value greater than 0.0?
  if (dot(a, vec4f(1.0)) < 1e-5) {
    return SmaaBlendingTaps(texCoord.xyxy, vec2f(1.0, 0.0));
  }

  let h = max(a.x, a.z) > max(a.y, a.w); // max(horizontal) > max(vertical)

  let blendingOffset = select(vec4f(0.0, a.y, 0.0, a.w), vec4f(a.x, 0.0, a.z, 0.0), h);
  var blendingWeight = select(a.yw, a.xz, h);
  blendingWeight /= dot(blendingWeight, vec2f(1.0));

  return SmaaBlendingTaps(
    blendingOffset * vec4f(texelSize, -texelSize) + texCoord.xyxy,
    blendingWeight
  );
}

fn smaaNeighborhoodBlendingSample(
  tex: texture_2d<f32>,
  texSampler: sampler,
  taps: SmaaBlendingTaps
) -> vec4f {
  // Bilinear filtering mixes the current pixel with the chosen neighbor
  var color = taps.weights.x * textureSampleLevel(tex, texSampler, taps.coords.xy, 0.0);
  if (taps.weights.y > 0.0) {
    color += taps.weights.y * textureSampleLevel(tex, texSampler, taps.coords.zw, 0.0);
  }
  return color;
}

fn smaaNeighborhoodBlending(
  colorTex: texture_2d<f32>,
  colorSampler: sampler,
  blendTex: texture_2d<f32>,
  blendSampler: sampler,
  texelSize: vec2f,
  texCoord: vec2f,
  offset: vec4f
) -> vec4f {
  let taps = smaaNeighborhoodBlendingTaps(blendTex, blendSampler, texelSize, texCoord, offset);
  return smaaNeighborhoodBlendingSample(colorTex, colorSampler, taps);
}

// Packs the antialiased velocity into the alpha channel, for
// smaaResolveReprojection.
fn smaaNeighborhoodBlendingReprojection(
  colorTex: texture_2d<f32>,
  colorSampler: sampler,
  blendTex: texture_2d<f32>,
  blendSampler: sampler,
  velocityTex: texture_2d<f32>,
  velocitySampler: sampler,
  texelSize: vec2f,
  texCoord: vec2f,
  offset: vec4f
) -> vec4f {
  let taps = smaaNeighborhoodBlendingTaps(blendTex, blendSampler, texelSize, texCoord, offset);
  let color = smaaNeighborhoodBlendingSample(colorTex, colorSampler, taps);
  // Decoded per tap, as the decoding need not be linear
  var velocity = taps.weights.x *
    smaaDecodeVelocity(textureSampleLevel(velocityTex, velocitySampler, taps.coords.xy, 0.0));
  if (taps.weights.y > 0.0) {
    velocity += taps.weights.y *
      smaaDecodeVelocity(textureSampleLevel(velocityTex, velocitySampler, taps.coords.zw, 0.0));
  }
  return vec4f(color.rgb, sqrt(5.0 * length(velocity)));
}
`;

var resolve_wgsl_default = `// SMAA temporal resolve (optional pass): blends the current frame with the
// previous one for the 2x temporal modes. Takes textures as parameters and
// declares no bindings. Requires smaaDecodeVelocity(), eg. from the velocity
// chunk.

// Range: [0, 80]. The higher, the sooner a moving pixel stops blending with
// its history.
override SMAA_REPROJECTION_WEIGHT_SCALE: f32 = 30.0;

fn smaaResolve(
  currentColorTex: texture_2d<f32>,
  previousColorTex: texture_2d<f32>,
  colorSampler: sampler,
  texCoord: vec2f
) -> vec4f {
  let current = textureSampleLevel(currentColorTex, colorSampler, texCoord, 0.0);
  let previous = textureSampleLevel(previousColorTex, colorSampler, texCoord, 0.0);
  return mix(current, previous, 0.5);
}

// Expects the current color's alpha written by
// smaaNeighborhoodBlendingReprojection, and the same velocity texture.
fn smaaResolveReprojection(
  currentColorTex: texture_2d<f32>,
  previousColorTex: texture_2d<f32>,
  colorSampler: sampler,
  velocityTex: texture_2d<f32>,
  velocitySampler: sampler,
  texCoord: vec2f
) -> vec4f {
  // Velocity is assumed to be calculated for motion blur, so it is inverted
  // for reprojection
  let velocity = -smaaDecodeVelocity(textureSampleLevel(velocityTex, velocitySampler, texCoord, 0.0));

  let current = textureSampleLevel(currentColorTex, colorSampler, texCoord, 0.0);
  let previous = textureSampleLevel(previousColorTex, colorSampler, texCoord + velocity, 0.0);

  // Attenuate the previous pixel if the velocity is different
  let delta = abs(current.a * current.a - previous.a * previous.a) / 5.0;
  let weight = 0.5 * saturate(1.0 - sqrt(delta) * SMAA_REPROJECTION_WEIGHT_SCALE);

  return mix(current, previous, weight);
}
`;

/**
* The renderer's motion vectors point from this frame to the last (see
* FRAGMENT_VELOCITY), SMAA's the other way round, as a motion blur velocity
* buffer would.
*/
const decodeVelocity = `
fn smaaDecodeVelocity(sample: vec4f) -> vec2f {
  return -sample.rg;
}
`;
/**
* Pass 1: writes the left/top edge pair, discarding where there is none.
*
* Luma or color edges by default, `SMAA_EDGES_DEPTH` for depth ones, and
* `USE_SMAA_PREDICATION` to lower the luma/color threshold where depth has an
* edge.
*/
const smaaEdgesShader = (defines = /* @__PURE__ */ new Set()) => {
	const depth = defines.has("SMAA_EDGES_DEPTH");
	const color = defines.has("SMAA_EDGES_COLOR");
	const predication = !depth && defines.has("USE_SMAA_PREDICATION");
	const alloc = createBindingAllocator(1);
	let edgeDetectionCall = "smaaDepthEdgeDetection(uDepthTexture, uDepthTextureSampler, input.texCoord0, offsets[0])";
	if (!depth) edgeDetectionCall = `${color ? "smaaColorEdgeDetection" : "smaaLumaEdgeDetection"}(
    uTexture,
    uTextureSampler,
    input.texCoord0,
    offsets[0],
    offsets[1],
    offsets[2],
    ${predication ? "smaaCalculatePredicatedThreshold(uDepthTexture, uDepthTextureSampler, input.texCoord0, offsets[0])" : "vec2f(SMAA_THRESHOLD)"}
  )`;
	return formatShader(`
${postProcessingStruct}

${depth ? "" : textureSamplerDeclaration(0, alloc.nextTextureSampler(), "uTexture")}
${depth || predication ? textureSamplerDeclaration(0, alloc.nextTextureSampler(), "uDepthTexture", "texture_depth_2d") : ""}

${fullscreenVertex()}

// Includes
${edges_wgsl_default}

@fragment
fn fragmentMain(input: VertexOutput) -> @location(0) vec4f {
  let offsets = smaaEdgeDetectionOffsets(input.texCoord0, uPostProcessing.texelSize);

  let edges = ${edgeDetectionCall};

  return vec4f(edges, 0.0, 1.0);
}
`);
};
/**
* Pass 2: turns edges into per-side blending weights. Subsample indices are
* zero for 1x, and select the area texture's rows matching the jitter for T2x.
*/
const smaaWeightsShader = () => {
	const alloc = createBindingAllocator(1);
	return formatShader(`
${postProcessingStruct}

struct SMAA {
  subsampleIndices: vec4f,
}
@group(0) @binding(${alloc.next()}) var<uniform> uSMAA: SMAA;

${textureSamplerDeclaration(0, alloc.nextTextureSampler(), "uEdgesTexture")}
${textureSamplerDeclaration(0, alloc.nextTextureSampler(), "uAreaTexture")}
${textureSamplerDeclaration(0, alloc.nextTextureSampler(), "uSearchTexture")}

${fullscreenVertex()}

// Includes
${weights_wgsl_default}

@fragment
fn fragmentMain(input: VertexOutput) -> @location(0) vec4f {
  let viewportSize = uPostProcessing.viewportSize;
  let texelSize = uPostProcessing.texelSize;
  let offsets = smaaBlendingWeightCalculationOffsets(input.texCoord0, texelSize);

  return smaaBlendingWeightCalculation(
    uEdgesTexture,
    uEdgesTextureSampler,
    uAreaTexture,
    uAreaTextureSampler,
    uSearchTexture,
    uSearchTextureSampler,
    viewportSize,
    texelSize,
    input.texCoord0,
    input.texCoord0 * viewportSize,
    offsets[0],
    offsets[1],
    offsets[2],
    uSMAA.subsampleIndices
  );
}
`);
};
/**
* Pass 3: blends each pixel with the neighbour its weights point at.
* `USE_SMAA_REPROJECTION` also packs the antialiased velocity into alpha, for
* the temporal resolve.
*/
const smaaBlendShader = (defines = /* @__PURE__ */ new Set()) => {
	const reprojection = defines.has("USE_SMAA_REPROJECTION");
	const alloc = createBindingAllocator(1);
	return formatShader(`
${postProcessingStruct}

${textureSamplerDeclaration(0, alloc.nextTextureSampler(), "uTexture")}
${textureSamplerDeclaration(0, alloc.nextTextureSampler(), "uBlendTexture")}
${reprojection ? textureSamplerDeclaration(0, alloc.nextTextureSampler(), "uVelocityTexture") : ""}

${fullscreenVertex()}

// Includes
${decodeVelocity}
${blend_wgsl_default}

@fragment
fn fragmentMain(input: VertexOutput) -> @location(0) vec4f {
  let texelSize = uPostProcessing.texelSize;

  return ${reprojection ? "smaaNeighborhoodBlendingReprojection" : "smaaNeighborhoodBlending"}(
    uTexture,
    uTextureSampler,
    uBlendTexture,
    uBlendTextureSampler,${reprojection ? `
    uVelocityTexture,
    uVelocityTextureSampler,` : ""}
    texelSize,
    input.texCoord0,
    smaaNeighborhoodBlendingOffset(input.texCoord0, texelSize)
  );
}
`);
};
/**
* T2x resolve: this frame's blend output (`uTexture`) with the previous one's
* (`uHistoryTexture`), both read through `uTextureSampler`.
* `USE_SMAA_REPROJECTION` follows the velocity to where each pixel was, and
* takes alpha from the image SMAA started from (`uColorTexture`): the blend
* packed velocity where the image's own alpha was, and the chain after this
* composites with it.
*/
const smaaResolveShader = (defines = /* @__PURE__ */ new Set()) => {
	const reprojection = defines.has("USE_SMAA_REPROJECTION");
	const alloc = createBindingAllocator(1);
	return formatShader(`
${postProcessingStruct}

${textureSamplerDeclaration(0, alloc.nextTextureSampler(), "uTexture")}
${bindingDeclaration(0, alloc.next(), "uHistoryTexture", "texture_2d<f32>")}
${reprojection ? `${textureSamplerDeclaration(0, alloc.nextTextureSampler(), "uVelocityTexture")}
${bindingDeclaration(0, alloc.next(), "uColorTexture", "texture_2d<f32>")}` : ""}

${fullscreenVertex()}

// Includes
${decodeVelocity}
${resolve_wgsl_default}

@fragment
fn fragmentMain(input: VertexOutput) -> @location(0) vec4f {
  ${reprojection ? `let resolved = smaaResolveReprojection(
    uTexture,
    uHistoryTexture,
    uTextureSampler,
    uVelocityTexture,
    uVelocityTextureSampler,
    input.texCoord0
  );
  let alpha = textureSampleLevel(uColorTexture, uTextureSampler, input.texCoord0, 0.0).a;

  return vec4f(resolved.rgb, alpha);` : `return smaaResolve(uTexture, uHistoryTexture, uTextureSampler, input.texCoord0);`}
}
`);
};

export { shared as A, createTimestampQuery as C, updateBuffer as D, isGpuBuffer as E, isTypedArray as M, assertSchema as O, untrackResource as S, createBuffer as T, resetFrameTiming as _, copyExternalImage as a, trackPassTiming as b, generateMipmaps as c, completeFrameTiming as d, debugCounters as f, resetFrameCounters as g, recordCacheAccess as h, smaaWeightsShader as i, alignTo as j, objectId as k, isGpuTexture as l, debugLog as m, smaaEdgesShader as n, createTexture as o, debugGroupsEnabled as p, smaaResolveShader as r, fullMipLevelCount as s, smaaBlendShader as t, textureByteSize as u, resolveFrameTiming as v, BUFFER_USAGE_PRESETS as w, trackResource as x, trackCollectable as y };