var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// ../../../node_modules/unenv/dist/runtime/_internal/utils.mjs
// @__NO_SIDE_EFFECTS__
function createNotImplementedError(name) {
  return new Error(`[unenv] ${name} is not implemented yet!`);
}
__name(createNotImplementedError, "createNotImplementedError");
// @__NO_SIDE_EFFECTS__
function notImplemented(name) {
  const fn = /* @__PURE__ */ __name(() => {
    throw /* @__PURE__ */ createNotImplementedError(name);
  }, "fn");
  return Object.assign(fn, { __unenv__: true });
}
__name(notImplemented, "notImplemented");
// @__NO_SIDE_EFFECTS__
function notImplementedClass(name) {
  return class {
    __unenv__ = true;
    constructor() {
      throw new Error(`[unenv] ${name} is not implemented yet!`);
    }
  };
}
__name(notImplementedClass, "notImplementedClass");

// ../../../node_modules/unenv/dist/runtime/node/internal/perf_hooks/performance.mjs
var _timeOrigin = globalThis.performance?.timeOrigin ?? Date.now();
var _performanceNow = globalThis.performance?.now ? globalThis.performance.now.bind(globalThis.performance) : () => Date.now() - _timeOrigin;
var nodeTiming = {
  name: "node",
  entryType: "node",
  startTime: 0,
  duration: 0,
  nodeStart: 0,
  v8Start: 0,
  bootstrapComplete: 0,
  environment: 0,
  loopStart: 0,
  loopExit: 0,
  idleTime: 0,
  uvMetricsInfo: {
    loopCount: 0,
    events: 0,
    eventsWaiting: 0
  },
  detail: void 0,
  toJSON() {
    return this;
  }
};
var PerformanceEntry = class {
  static {
    __name(this, "PerformanceEntry");
  }
  __unenv__ = true;
  detail;
  entryType = "event";
  name;
  startTime;
  constructor(name, options) {
    this.name = name;
    this.startTime = options?.startTime || _performanceNow();
    this.detail = options?.detail;
  }
  get duration() {
    return _performanceNow() - this.startTime;
  }
  toJSON() {
    return {
      name: this.name,
      entryType: this.entryType,
      startTime: this.startTime,
      duration: this.duration,
      detail: this.detail
    };
  }
};
var PerformanceMark = class PerformanceMark2 extends PerformanceEntry {
  static {
    __name(this, "PerformanceMark");
  }
  entryType = "mark";
  constructor() {
    super(...arguments);
  }
  get duration() {
    return 0;
  }
};
var PerformanceMeasure = class extends PerformanceEntry {
  static {
    __name(this, "PerformanceMeasure");
  }
  entryType = "measure";
};
var PerformanceResourceTiming = class extends PerformanceEntry {
  static {
    __name(this, "PerformanceResourceTiming");
  }
  entryType = "resource";
  serverTiming = [];
  connectEnd = 0;
  connectStart = 0;
  decodedBodySize = 0;
  domainLookupEnd = 0;
  domainLookupStart = 0;
  encodedBodySize = 0;
  fetchStart = 0;
  initiatorType = "";
  name = "";
  nextHopProtocol = "";
  redirectEnd = 0;
  redirectStart = 0;
  requestStart = 0;
  responseEnd = 0;
  responseStart = 0;
  secureConnectionStart = 0;
  startTime = 0;
  transferSize = 0;
  workerStart = 0;
  responseStatus = 0;
};
var PerformanceObserverEntryList = class {
  static {
    __name(this, "PerformanceObserverEntryList");
  }
  __unenv__ = true;
  getEntries() {
    return [];
  }
  getEntriesByName(_name, _type) {
    return [];
  }
  getEntriesByType(type) {
    return [];
  }
};
var Performance = class {
  static {
    __name(this, "Performance");
  }
  __unenv__ = true;
  timeOrigin = _timeOrigin;
  eventCounts = /* @__PURE__ */ new Map();
  _entries = [];
  _resourceTimingBufferSize = 0;
  navigation = void 0;
  timing = void 0;
  timerify(_fn, _options) {
    throw createNotImplementedError("Performance.timerify");
  }
  get nodeTiming() {
    return nodeTiming;
  }
  eventLoopUtilization() {
    return {};
  }
  markResourceTiming() {
    return new PerformanceResourceTiming("");
  }
  onresourcetimingbufferfull = null;
  now() {
    if (this.timeOrigin === _timeOrigin) {
      return _performanceNow();
    }
    return Date.now() - this.timeOrigin;
  }
  clearMarks(markName) {
    this._entries = markName ? this._entries.filter((e) => e.name !== markName) : this._entries.filter((e) => e.entryType !== "mark");
  }
  clearMeasures(measureName) {
    this._entries = measureName ? this._entries.filter((e) => e.name !== measureName) : this._entries.filter((e) => e.entryType !== "measure");
  }
  clearResourceTimings() {
    this._entries = this._entries.filter((e) => e.entryType !== "resource" || e.entryType !== "navigation");
  }
  getEntries() {
    return this._entries;
  }
  getEntriesByName(name, type) {
    return this._entries.filter((e) => e.name === name && (!type || e.entryType === type));
  }
  getEntriesByType(type) {
    return this._entries.filter((e) => e.entryType === type);
  }
  mark(name, options) {
    const entry = new PerformanceMark(name, options);
    this._entries.push(entry);
    return entry;
  }
  measure(measureName, startOrMeasureOptions, endMark) {
    let start;
    let end;
    if (typeof startOrMeasureOptions === "string") {
      start = this.getEntriesByName(startOrMeasureOptions, "mark")[0]?.startTime;
      end = this.getEntriesByName(endMark, "mark")[0]?.startTime;
    } else {
      start = Number.parseFloat(startOrMeasureOptions?.start) || this.now();
      end = Number.parseFloat(startOrMeasureOptions?.end) || this.now();
    }
    const entry = new PerformanceMeasure(measureName, {
      startTime: start,
      detail: {
        start,
        end
      }
    });
    this._entries.push(entry);
    return entry;
  }
  setResourceTimingBufferSize(maxSize) {
    this._resourceTimingBufferSize = maxSize;
  }
  addEventListener(type, listener, options) {
    throw createNotImplementedError("Performance.addEventListener");
  }
  removeEventListener(type, listener, options) {
    throw createNotImplementedError("Performance.removeEventListener");
  }
  dispatchEvent(event) {
    throw createNotImplementedError("Performance.dispatchEvent");
  }
  toJSON() {
    return this;
  }
};
var PerformanceObserver = class {
  static {
    __name(this, "PerformanceObserver");
  }
  __unenv__ = true;
  static supportedEntryTypes = [];
  _callback = null;
  constructor(callback) {
    this._callback = callback;
  }
  takeRecords() {
    return [];
  }
  disconnect() {
    throw createNotImplementedError("PerformanceObserver.disconnect");
  }
  observe(options) {
    throw createNotImplementedError("PerformanceObserver.observe");
  }
  bind(fn) {
    return fn;
  }
  runInAsyncScope(fn, thisArg, ...args) {
    return fn.call(thisArg, ...args);
  }
  asyncId() {
    return 0;
  }
  triggerAsyncId() {
    return 0;
  }
  emitDestroy() {
    return this;
  }
};
var performance = globalThis.performance && "addEventListener" in globalThis.performance ? globalThis.performance : new Performance();

// ../../../node_modules/@cloudflare/unenv-preset/dist/runtime/polyfill/performance.mjs
if (!("__unenv__" in performance)) {
  const proto = Performance.prototype;
  for (const key of Object.getOwnPropertyNames(proto)) {
    if (key !== "constructor" && !(key in performance)) {
      const desc = Object.getOwnPropertyDescriptor(proto, key);
      if (desc) {
        Object.defineProperty(performance, key, desc);
      }
    }
  }
}
globalThis.performance = performance;
globalThis.Performance = Performance;
globalThis.PerformanceEntry = PerformanceEntry;
globalThis.PerformanceMark = PerformanceMark;
globalThis.PerformanceMeasure = PerformanceMeasure;
globalThis.PerformanceObserver = PerformanceObserver;
globalThis.PerformanceObserverEntryList = PerformanceObserverEntryList;
globalThis.PerformanceResourceTiming = PerformanceResourceTiming;

// ../../../node_modules/unenv/dist/runtime/node/console.mjs
import { Writable } from "node:stream";

// ../../../node_modules/unenv/dist/runtime/mock/noop.mjs
var noop_default = Object.assign(() => {
}, { __unenv__: true });

// ../../../node_modules/unenv/dist/runtime/node/console.mjs
var _console = globalThis.console;
var _ignoreErrors = true;
var _stderr = new Writable();
var _stdout = new Writable();
var log = _console?.log ?? noop_default;
var info = _console?.info ?? log;
var trace = _console?.trace ?? info;
var debug = _console?.debug ?? log;
var table = _console?.table ?? log;
var error = _console?.error ?? log;
var warn = _console?.warn ?? error;
var createTask = _console?.createTask ?? /* @__PURE__ */ notImplemented("console.createTask");
var clear = _console?.clear ?? noop_default;
var count = _console?.count ?? noop_default;
var countReset = _console?.countReset ?? noop_default;
var dir = _console?.dir ?? noop_default;
var dirxml = _console?.dirxml ?? noop_default;
var group = _console?.group ?? noop_default;
var groupEnd = _console?.groupEnd ?? noop_default;
var groupCollapsed = _console?.groupCollapsed ?? noop_default;
var profile = _console?.profile ?? noop_default;
var profileEnd = _console?.profileEnd ?? noop_default;
var time = _console?.time ?? noop_default;
var timeEnd = _console?.timeEnd ?? noop_default;
var timeLog = _console?.timeLog ?? noop_default;
var timeStamp = _console?.timeStamp ?? noop_default;
var Console = _console?.Console ?? /* @__PURE__ */ notImplementedClass("console.Console");
var _times = /* @__PURE__ */ new Map();
var _stdoutErrorHandler = noop_default;
var _stderrErrorHandler = noop_default;

// ../../../node_modules/@cloudflare/unenv-preset/dist/runtime/node/console.mjs
var workerdConsole = globalThis["console"];
var {
  assert,
  clear: clear2,
  // @ts-expect-error undocumented public API
  context,
  count: count2,
  countReset: countReset2,
  // @ts-expect-error undocumented public API
  createTask: createTask2,
  debug: debug2,
  dir: dir2,
  dirxml: dirxml2,
  error: error2,
  group: group2,
  groupCollapsed: groupCollapsed2,
  groupEnd: groupEnd2,
  info: info2,
  log: log2,
  profile: profile2,
  profileEnd: profileEnd2,
  table: table2,
  time: time2,
  timeEnd: timeEnd2,
  timeLog: timeLog2,
  timeStamp: timeStamp2,
  trace: trace2,
  warn: warn2
} = workerdConsole;
Object.assign(workerdConsole, {
  Console,
  _ignoreErrors,
  _stderr,
  _stderrErrorHandler,
  _stdout,
  _stdoutErrorHandler,
  _times
});
var console_default = workerdConsole;

// ../../../node_modules/wrangler/_virtual_unenv_global_polyfill-@cloudflare-unenv-preset-node-console
globalThis.console = console_default;

// ../../../node_modules/unenv/dist/runtime/node/internal/process/hrtime.mjs
var hrtime = /* @__PURE__ */ Object.assign(/* @__PURE__ */ __name(function hrtime2(startTime) {
  const now = Date.now();
  const seconds = Math.trunc(now / 1e3);
  const nanos = now % 1e3 * 1e6;
  if (startTime) {
    let diffSeconds = seconds - startTime[0];
    let diffNanos = nanos - startTime[0];
    if (diffNanos < 0) {
      diffSeconds = diffSeconds - 1;
      diffNanos = 1e9 + diffNanos;
    }
    return [diffSeconds, diffNanos];
  }
  return [seconds, nanos];
}, "hrtime"), { bigint: /* @__PURE__ */ __name(function bigint() {
  return BigInt(Date.now() * 1e6);
}, "bigint") });

// ../../../node_modules/unenv/dist/runtime/node/internal/process/process.mjs
import { EventEmitter } from "node:events";

// ../../../node_modules/unenv/dist/runtime/node/internal/tty/read-stream.mjs
var ReadStream = class {
  static {
    __name(this, "ReadStream");
  }
  fd;
  isRaw = false;
  isTTY = false;
  constructor(fd) {
    this.fd = fd;
  }
  setRawMode(mode) {
    this.isRaw = mode;
    return this;
  }
};

// ../../../node_modules/unenv/dist/runtime/node/internal/tty/write-stream.mjs
var WriteStream = class {
  static {
    __name(this, "WriteStream");
  }
  fd;
  columns = 80;
  rows = 24;
  isTTY = false;
  constructor(fd) {
    this.fd = fd;
  }
  clearLine(dir3, callback) {
    callback && callback();
    return false;
  }
  clearScreenDown(callback) {
    callback && callback();
    return false;
  }
  cursorTo(x, y, callback) {
    callback && typeof callback === "function" && callback();
    return false;
  }
  moveCursor(dx, dy, callback) {
    callback && callback();
    return false;
  }
  getColorDepth(env2) {
    return 1;
  }
  hasColors(count3, env2) {
    return false;
  }
  getWindowSize() {
    return [this.columns, this.rows];
  }
  write(str, encoding, cb) {
    if (str instanceof Uint8Array) {
      str = new TextDecoder().decode(str);
    }
    try {
      console.log(str);
    } catch {
    }
    cb && typeof cb === "function" && cb();
    return false;
  }
};

// ../../../node_modules/unenv/dist/runtime/node/internal/process/node-version.mjs
var NODE_VERSION = "22.14.0";

// ../../../node_modules/unenv/dist/runtime/node/internal/process/process.mjs
var Process = class _Process extends EventEmitter {
  static {
    __name(this, "Process");
  }
  env;
  hrtime;
  nextTick;
  constructor(impl) {
    super();
    this.env = impl.env;
    this.hrtime = impl.hrtime;
    this.nextTick = impl.nextTick;
    for (const prop of [...Object.getOwnPropertyNames(_Process.prototype), ...Object.getOwnPropertyNames(EventEmitter.prototype)]) {
      const value = this[prop];
      if (typeof value === "function") {
        this[prop] = value.bind(this);
      }
    }
  }
  // --- event emitter ---
  emitWarning(warning, type, code) {
    console.warn(`${code ? `[${code}] ` : ""}${type ? `${type}: ` : ""}${warning}`);
  }
  emit(...args) {
    return super.emit(...args);
  }
  listeners(eventName) {
    return super.listeners(eventName);
  }
  // --- stdio (lazy initializers) ---
  #stdin;
  #stdout;
  #stderr;
  get stdin() {
    return this.#stdin ??= new ReadStream(0);
  }
  get stdout() {
    return this.#stdout ??= new WriteStream(1);
  }
  get stderr() {
    return this.#stderr ??= new WriteStream(2);
  }
  // --- cwd ---
  #cwd = "/";
  chdir(cwd2) {
    this.#cwd = cwd2;
  }
  cwd() {
    return this.#cwd;
  }
  // --- dummy props and getters ---
  arch = "";
  platform = "";
  argv = [];
  argv0 = "";
  execArgv = [];
  execPath = "";
  title = "";
  pid = 200;
  ppid = 100;
  get version() {
    return `v${NODE_VERSION}`;
  }
  get versions() {
    return { node: NODE_VERSION };
  }
  get allowedNodeEnvironmentFlags() {
    return /* @__PURE__ */ new Set();
  }
  get sourceMapsEnabled() {
    return false;
  }
  get debugPort() {
    return 0;
  }
  get throwDeprecation() {
    return false;
  }
  get traceDeprecation() {
    return false;
  }
  get features() {
    return {};
  }
  get release() {
    return {};
  }
  get connected() {
    return false;
  }
  get config() {
    return {};
  }
  get moduleLoadList() {
    return [];
  }
  constrainedMemory() {
    return 0;
  }
  availableMemory() {
    return 0;
  }
  uptime() {
    return 0;
  }
  resourceUsage() {
    return {};
  }
  // --- noop methods ---
  ref() {
  }
  unref() {
  }
  // --- unimplemented methods ---
  umask() {
    throw createNotImplementedError("process.umask");
  }
  getBuiltinModule() {
    return void 0;
  }
  getActiveResourcesInfo() {
    throw createNotImplementedError("process.getActiveResourcesInfo");
  }
  exit() {
    throw createNotImplementedError("process.exit");
  }
  reallyExit() {
    throw createNotImplementedError("process.reallyExit");
  }
  kill() {
    throw createNotImplementedError("process.kill");
  }
  abort() {
    throw createNotImplementedError("process.abort");
  }
  dlopen() {
    throw createNotImplementedError("process.dlopen");
  }
  setSourceMapsEnabled() {
    throw createNotImplementedError("process.setSourceMapsEnabled");
  }
  loadEnvFile() {
    throw createNotImplementedError("process.loadEnvFile");
  }
  disconnect() {
    throw createNotImplementedError("process.disconnect");
  }
  cpuUsage() {
    throw createNotImplementedError("process.cpuUsage");
  }
  setUncaughtExceptionCaptureCallback() {
    throw createNotImplementedError("process.setUncaughtExceptionCaptureCallback");
  }
  hasUncaughtExceptionCaptureCallback() {
    throw createNotImplementedError("process.hasUncaughtExceptionCaptureCallback");
  }
  initgroups() {
    throw createNotImplementedError("process.initgroups");
  }
  openStdin() {
    throw createNotImplementedError("process.openStdin");
  }
  assert() {
    throw createNotImplementedError("process.assert");
  }
  binding() {
    throw createNotImplementedError("process.binding");
  }
  // --- attached interfaces ---
  permission = { has: /* @__PURE__ */ notImplemented("process.permission.has") };
  report = {
    directory: "",
    filename: "",
    signal: "SIGUSR2",
    compact: false,
    reportOnFatalError: false,
    reportOnSignal: false,
    reportOnUncaughtException: false,
    getReport: /* @__PURE__ */ notImplemented("process.report.getReport"),
    writeReport: /* @__PURE__ */ notImplemented("process.report.writeReport")
  };
  finalization = {
    register: /* @__PURE__ */ notImplemented("process.finalization.register"),
    unregister: /* @__PURE__ */ notImplemented("process.finalization.unregister"),
    registerBeforeExit: /* @__PURE__ */ notImplemented("process.finalization.registerBeforeExit")
  };
  memoryUsage = Object.assign(() => ({
    arrayBuffers: 0,
    rss: 0,
    external: 0,
    heapTotal: 0,
    heapUsed: 0
  }), { rss: /* @__PURE__ */ __name(() => 0, "rss") });
  // --- undefined props ---
  mainModule = void 0;
  domain = void 0;
  // optional
  send = void 0;
  exitCode = void 0;
  channel = void 0;
  getegid = void 0;
  geteuid = void 0;
  getgid = void 0;
  getgroups = void 0;
  getuid = void 0;
  setegid = void 0;
  seteuid = void 0;
  setgid = void 0;
  setgroups = void 0;
  setuid = void 0;
  // internals
  _events = void 0;
  _eventsCount = void 0;
  _exiting = void 0;
  _maxListeners = void 0;
  _debugEnd = void 0;
  _debugProcess = void 0;
  _fatalException = void 0;
  _getActiveHandles = void 0;
  _getActiveRequests = void 0;
  _kill = void 0;
  _preload_modules = void 0;
  _rawDebug = void 0;
  _startProfilerIdleNotifier = void 0;
  _stopProfilerIdleNotifier = void 0;
  _tickCallback = void 0;
  _disconnect = void 0;
  _handleQueue = void 0;
  _pendingMessage = void 0;
  _channel = void 0;
  _send = void 0;
  _linkedBinding = void 0;
};

// ../../../node_modules/@cloudflare/unenv-preset/dist/runtime/node/process.mjs
var globalProcess = globalThis["process"];
var getBuiltinModule = globalProcess.getBuiltinModule;
var workerdProcess = getBuiltinModule("node:process");
var unenvProcess = new Process({
  env: globalProcess.env,
  hrtime,
  // `nextTick` is available from workerd process v1
  nextTick: workerdProcess.nextTick
});
var { exit, features, platform } = workerdProcess;
var {
  _channel,
  _debugEnd,
  _debugProcess,
  _disconnect,
  _events,
  _eventsCount,
  _exiting,
  _fatalException,
  _getActiveHandles,
  _getActiveRequests,
  _handleQueue,
  _kill,
  _linkedBinding,
  _maxListeners,
  _pendingMessage,
  _preload_modules,
  _rawDebug,
  _send,
  _startProfilerIdleNotifier,
  _stopProfilerIdleNotifier,
  _tickCallback,
  abort,
  addListener,
  allowedNodeEnvironmentFlags,
  arch,
  argv,
  argv0,
  assert: assert2,
  availableMemory,
  binding,
  channel,
  chdir,
  config,
  connected,
  constrainedMemory,
  cpuUsage,
  cwd,
  debugPort,
  disconnect,
  dlopen,
  domain,
  emit,
  emitWarning,
  env,
  eventNames,
  execArgv,
  execPath,
  exitCode,
  finalization,
  getActiveResourcesInfo,
  getegid,
  geteuid,
  getgid,
  getgroups,
  getMaxListeners,
  getuid,
  hasUncaughtExceptionCaptureCallback,
  hrtime: hrtime3,
  initgroups,
  kill,
  listenerCount,
  listeners,
  loadEnvFile,
  mainModule,
  memoryUsage,
  moduleLoadList,
  nextTick,
  off,
  on,
  once,
  openStdin,
  permission,
  pid,
  ppid,
  prependListener,
  prependOnceListener,
  rawListeners,
  reallyExit,
  ref,
  release,
  removeAllListeners,
  removeListener,
  report,
  resourceUsage,
  send,
  setegid,
  seteuid,
  setgid,
  setgroups,
  setMaxListeners,
  setSourceMapsEnabled,
  setuid,
  setUncaughtExceptionCaptureCallback,
  sourceMapsEnabled,
  stderr,
  stdin,
  stdout,
  throwDeprecation,
  title,
  traceDeprecation,
  umask,
  unref,
  uptime,
  version,
  versions
} = unenvProcess;
var _process = {
  abort,
  addListener,
  allowedNodeEnvironmentFlags,
  hasUncaughtExceptionCaptureCallback,
  setUncaughtExceptionCaptureCallback,
  loadEnvFile,
  sourceMapsEnabled,
  arch,
  argv,
  argv0,
  chdir,
  config,
  connected,
  constrainedMemory,
  availableMemory,
  cpuUsage,
  cwd,
  debugPort,
  dlopen,
  disconnect,
  emit,
  emitWarning,
  env,
  eventNames,
  execArgv,
  execPath,
  exit,
  finalization,
  features,
  getBuiltinModule,
  getActiveResourcesInfo,
  getMaxListeners,
  hrtime: hrtime3,
  kill,
  listeners,
  listenerCount,
  memoryUsage,
  nextTick,
  on,
  off,
  once,
  pid,
  platform,
  ppid,
  prependListener,
  prependOnceListener,
  rawListeners,
  release,
  removeAllListeners,
  removeListener,
  report,
  resourceUsage,
  setMaxListeners,
  setSourceMapsEnabled,
  stderr,
  stdin,
  stdout,
  title,
  throwDeprecation,
  traceDeprecation,
  umask,
  uptime,
  version,
  versions,
  // @ts-expect-error old API
  domain,
  initgroups,
  moduleLoadList,
  reallyExit,
  openStdin,
  assert: assert2,
  binding,
  send,
  exitCode,
  channel,
  getegid,
  geteuid,
  getgid,
  getgroups,
  getuid,
  setegid,
  seteuid,
  setgid,
  setgroups,
  setuid,
  permission,
  mainModule,
  _events,
  _eventsCount,
  _exiting,
  _maxListeners,
  _debugEnd,
  _debugProcess,
  _fatalException,
  _getActiveHandles,
  _getActiveRequests,
  _kill,
  _preload_modules,
  _rawDebug,
  _startProfilerIdleNotifier,
  _stopProfilerIdleNotifier,
  _tickCallback,
  _disconnect,
  _handleQueue,
  _pendingMessage,
  _channel,
  _send,
  _linkedBinding
};
var process_default = _process;

// ../../../node_modules/wrangler/_virtual_unenv_global_polyfill-@cloudflare-unenv-preset-node-process
globalThis.process = process_default;

// _worker.js
var UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
var PART_SIZE = 8 * 1024 * 1024;
var MAX_UPLOAD_ID_LENGTH = 1024;
var MAX_THUMBNAIL_SIZE = 2 * 1024 * 1024;
var MAX_JSON_SIZE = 64 * 1024;
function parseByteRange(value, size) {
  if (value === null) return null;
  const match = /^bytes=(\d*)-(\d*)$/i.exec(value.trim());
  if (!match || !match[1] && !match[2] || size <= 0) return false;
  if (!match[1]) {
    const suffixLength = Number(match[2]);
    if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) return false;
    const length = Math.min(suffixLength, size);
    return { start: size - length, length };
  }
  const start = Number(match[1]);
  const requestedEnd = match[2] ? Number(match[2]) : size - 1;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(requestedEnd) || start < 0 || start >= size || requestedEnd < start) return false;
  const end = Math.min(requestedEnd, size - 1);
  return { start, length: end - start + 1 };
}
__name(parseByteRange, "parseByteRange");
function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" }
  });
}
__name(jsonResponse, "jsonResponse");
function isPublicMediaCorsRequest(request) {
  const { pathname } = new URL(request.url);
  if (!/^\/media\/[0-9a-f-]{36}\/(?:video|thumbnail)$/.test(pathname)) return false;
  if (request.method === "GET" || request.method === "HEAD") return true;
  return request.method === "OPTIONS" && ["GET", "HEAD"].includes(request.headers.get("access-control-request-method") ?? "");
}
__name(isPublicMediaCorsRequest, "isPublicMediaCorsRequest");
function escapeHtml(value) {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character] ?? character);
}
__name(escapeHtml, "escapeHtml");
function configuredBaseUrl(value, name) {
  if (!value?.trim()) throw new Error(`${name} is not configured. Set it to the full project URL, including https://.`);
  let url;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error(`${name} must be a valid full URL, for example https://your-project.supabase.co.`);
  }
  if (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname)) || url.username || url.password || url.search || url.hash) {
    throw new Error(`${name} must be an https:// URL without credentials, query, or fragment.`);
  }
  return url;
}
__name(configuredBaseUrl, "configuredBaseUrl");
function withCors(response, request, env2) {
  const headers = new Headers(response.headers);
  const origin = request.headers.get("origin");
  const allowedOrigins = env2.ALLOWED_ORIGINS.split(",").map((value) => value.trim()).filter(Boolean);
  headers.append("vary", "Origin");
  if (origin && isPublicMediaCorsRequest(request)) {
    headers.set("access-control-allow-origin", "*");
    headers.set("access-control-allow-methods", "GET, HEAD, OPTIONS");
    headers.set("access-control-allow-headers", "Range, If-Range");
    headers.set("access-control-expose-headers", "Accept-Ranges, Content-Length, Content-Range, ETag");
    headers.set("access-control-max-age", "86400");
  } else if (origin && allowedOrigins.includes(origin)) {
    headers.set("access-control-allow-origin", origin);
    headers.set("access-control-allow-methods", "GET, HEAD, POST, PUT, DELETE, OPTIONS");
    headers.set("access-control-allow-headers", "Authorization, Content-Type");
    headers.set("access-control-expose-headers", "Accept-Ranges, Content-Length, Content-Range, ETag");
    headers.set("access-control-max-age", "86400");
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}
__name(withCors, "withCors");
async function readLimitedBody(request, maxBytes) {
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new Error(`Request body exceeds the ${maxBytes}-byte limit.`);
    }
    chunks.push(value);
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}
__name(readLimitedBody, "readLimitedBody");
async function readJson(request) {
  const bytes = await readLimitedBody(request, MAX_JSON_SIZE);
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}
__name(readJson, "readJson");
function bearerToken(request) {
  const authorization = request.headers.get("authorization");
  const match = authorization && /^Bearer ([^\s]+)$/.exec(authorization);
  return match?.[1] ?? null;
}
__name(bearerToken, "bearerToken");
async function getAuthenticatedUser(request, env2) {
  const token = bearerToken(request);
  if (!token) return null;
  const response = await fetch(new URL("/auth/v1/user", configuredBaseUrl(env2.SUPABASE_URL, "SUPABASE_URL")), {
    headers: {
      apikey: env2.SUPABASE_ANON_KEY,
      authorization: `Bearer ${token}`
    }
  });
  if (response.status === 401 || response.status === 403) return null;
  if (!response.ok) throw new Error("Supabase authentication could not be verified.");
  const user = await response.json();
  return user.id && UUID_PATTERN.test(user.id) ? { id: user.id, token } : null;
}
__name(getAuthenticatedUser, "getAuthenticatedUser");
function validSharePaths(share, ownerId) {
  if (!UUID_PATTERN.test(share.id)) return false;
  const [ownerIdInPath, ...videoParts] = share.video_path.split("/");
  const [thumbnailOwnerId, ...thumbnailParts] = share.thumbnail_path.split("/");
  const extension = share.video_type === "video/mp4" ? "mp4" : "webm";
  return UUID_PATTERN.test(ownerIdInPath ?? "") && (!ownerId || ownerIdInPath === ownerId) && ownerIdInPath === thumbnailOwnerId && videoParts.length === 1 && videoParts[0] === `${share.id}.${extension}` && thumbnailParts.length === 1 && thumbnailParts[0] === `${share.id}.jpg`;
}
__name(validSharePaths, "validSharePaths");
async function getOwnedShare(shareId, userId, token, env2, allowExpired = false) {
  if (!UUID_PATTERN.test(shareId)) return null;
  const url = new URL("/rest/v1/video_shares", configuredBaseUrl(env2.SUPABASE_URL, "SUPABASE_URL"));
  url.searchParams.set("id", `eq.${shareId}`);
  url.searchParams.set("owner_id", `eq.${userId}`);
  url.searchParams.set(
    "select",
    "id,owner_id,video_path,thumbnail_path,video_type,storage_provider,video_size_bytes,expires_at"
  );
  const response = await fetch(url, {
    headers: {
      apikey: env2.SUPABASE_ANON_KEY,
      authorization: `Bearer ${token}`
    }
  });
  if (!response.ok) throw new Error("Could not verify the share reservation.");
  const shares = await response.json();
  const share = shares[0];
  if (!share || share.storage_provider !== "r2" || !validSharePaths(share, userId) || !allowExpired && Date.parse(share.expires_at) <= Date.now()) return null;
  return share;
}
__name(getOwnedShare, "getOwnedShare");
async function getPublicShare(shareId, env2) {
  if (!UUID_PATTERN.test(shareId)) return null;
  const url = new URL("/rest/v1/public_video_shares", configuredBaseUrl(env2.SUPABASE_URL, "SUPABASE_URL"));
  url.searchParams.set("id", `eq.${shareId}`);
  url.searchParams.set("select", "id,title,video_path,thumbnail_path,video_type,storage_provider,expires_at");
  const response = await fetch(url, {
    headers: {
      apikey: env2.SUPABASE_ANON_KEY,
      authorization: `Bearer ${env2.SUPABASE_ANON_KEY}`
    }
  });
  if (!response.ok) throw new Error("Could not verify the public share link.");
  const shares = await response.json();
  const share = shares[0];
  if (!share || share.storage_provider !== "r2" || Date.parse(share.expires_at) <= Date.now() || !validSharePaths(share)) return null;
  return share;
}
__name(getPublicShare, "getPublicShare");
async function handlePublicSharePage(request, env2, shareId) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }
  const share = await getPublicShare(shareId, env2);
  if (!share) return new Response("This shared video is unavailable or has expired.", { status: 404 });
  const pageUrl = escapeHtml(new URL(`/share/${share.id}`, request.url).toString());
  const videoUrl = escapeHtml(new URL(`/media/${share.id}/video`, request.url).toString());
  const thumbnailUrl = escapeHtml(new URL(`/media/${share.id}/thumbnail`, request.url).toString());
  const title2 = escapeHtml(share.title);
  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${title2} \xB7 SpeakyTrans</title>
    <meta name="description" content="Watch a video shared from SpeakyTrans.">
    <link rel="canonical" href="${pageUrl}">
    <meta property="og:site_name" content="SpeakyTrans">
    <meta property="og:type" content="video.other">
    <meta property="og:title" content="${title2}">
    <meta property="og:description" content="Watch this video shared from SpeakyTrans.">
    <meta property="og:url" content="${pageUrl}">
    <meta property="og:image" content="${thumbnailUrl}">
    <meta property="og:image:secure_url" content="${thumbnailUrl}">
    <meta property="og:image:type" content="image/jpeg">
    <meta property="og:image:width" content="1200">
    <meta property="og:image:height" content="630">
    <meta property="og:video" content="${videoUrl}">
    <meta property="og:video:secure_url" content="${videoUrl}">
    <meta property="og:video:type" content="${share.video_type}">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:title" content="${title2}">
    <meta name="twitter:description" content="Watch this video shared from SpeakyTrans.">
    <meta name="twitter:image" content="${thumbnailUrl}">
    <style>
      * { box-sizing: border-box; }
      body { align-items: center; background: #17151c; color: #f7f5fa; display: flex; font: 16px system-ui, sans-serif; justify-content: center; margin: 0; min-height: 100vh; padding: 24px; }
      main { max-width: 900px; width: 100%; }
      h1 { font-size: 20px; font-weight: 650; margin: 0 0 14px; }
      video { background: #08080a; border-radius: 12px; display: block; max-height: 78vh; width: 100%; }
      p { color: #bcb7c5; font-size: 13px; margin: 12px 0 0; }
    </style>
  </head>
  <body>
    <main>
      <h1>${title2}</h1>
      <video controls playsinline preload="metadata" poster="${thumbnailUrl}">
        <source src="${videoUrl}" type="${share.video_type}">
        Your browser does not support embedded video.
      </video>
      <p>Shared with SpeakyTrans.</p>
    </main>
  </body>
</html>`;
  return new Response(request.method === "HEAD" ? null : html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "public, max-age=60, must-revalidate",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; media-src https:; img-src https:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      "x-content-type-options": "nosniff"
    }
  });
}
__name(handlePublicSharePage, "handlePublicSharePage");
async function handlePublicMedia(request, env2, shareId, asset) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }
  const share = await getPublicShare(shareId, env2);
  if (!share) return new Response("This shared video is unavailable or has expired.", { status: 404 });
  const key = asset === "video" ? share.video_path : asset === "thumbnail" ? share.thumbnail_path : null;
  if (!key) return new Response("Not found.", { status: 404 });
  const object = request.method === "HEAD" ? await env2.MEDIA_BUCKET.head(key) : await env2.MEDIA_BUCKET.get(key, { range: request.headers });
  if (!object) return new Response("Not found.", { status: 404 });
  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("content-type", asset === "video" ? share.video_type : "image/jpeg");
  headers.set("accept-ranges", "bytes");
  headers.set("etag", object.httpEtag);
  headers.set("cache-control", "public, max-age=60, must-revalidate");
  if (request.method === "HEAD") {
    headers.set("content-length", String(object.size));
    return new Response(null, { headers });
  }
  if (!("body" in object) || !(object.body instanceof ReadableStream)) {
    return new Response(null, { status: 412, headers });
  }
  const range = parseByteRange(request.headers.get("range"), object.size);
  if (range === false) {
    headers.set("content-range", `bytes */${object.size}`);
    return new Response(null, { status: 416, headers });
  }
  if (!range) {
    headers.set("content-length", String(object.size));
    return new Response(object.body, { headers });
  }
  const end = range.start + range.length - 1;
  headers.set("content-range", `bytes ${range.start}-${end}/${object.size}`);
  headers.set("content-length", String(range.length));
  return new Response(object.body, { status: 206, headers });
}
__name(handlePublicMedia, "handlePublicMedia");
async function handleCreateMultipart(env2, shareId, userId, token) {
  const share = await getOwnedShare(shareId, userId, token, env2);
  if (!share) return jsonResponse({ error: "Share reservation is missing or expired." }, 404);
  const upload = await env2.MEDIA_BUCKET.createMultipartUpload(share.video_path, {
    httpMetadata: {
      contentType: share.video_type,
      cacheControl: "public, max-age=60"
    },
    customMetadata: { shareId: share.id, ownerId: userId }
  });
  return jsonResponse({ uploadId: upload.uploadId });
}
__name(handleCreateMultipart, "handleCreateMultipart");
async function handleUploadPart(request, env2, shareId, userId, token, url) {
  const share = await getOwnedShare(shareId, userId, token, env2);
  if (!share) return jsonResponse({ error: "Share reservation is missing or expired." }, 404);
  const uploadId = url.searchParams.get("uploadId");
  const partNumber = Number(url.searchParams.get("partNumber"));
  const totalParts = Math.ceil(share.video_size_bytes / PART_SIZE);
  if (!uploadId || uploadId.length > MAX_UPLOAD_ID_LENGTH || !Number.isInteger(partNumber) || partNumber < 1 || partNumber > totalParts) return jsonResponse({ error: "Invalid multipart upload details." }, 400);
  const expectedSize = Math.min(PART_SIZE, share.video_size_bytes - (partNumber - 1) * PART_SIZE);
  const body = await readLimitedBody(request, PART_SIZE);
  if (body.byteLength !== expectedSize) {
    return jsonResponse({ error: "Uploaded part size does not match the reserved video size." }, 400);
  }
  const upload = env2.MEDIA_BUCKET.resumeMultipartUpload(share.video_path, uploadId);
  const part = await upload.uploadPart(partNumber, body);
  return jsonResponse({ partNumber: part.partNumber, etag: part.etag });
}
__name(handleUploadPart, "handleUploadPart");
async function handleCompleteMultipart(request, env2, shareId, userId, token, url) {
  const share = await getOwnedShare(shareId, userId, token, env2);
  if (!share) return jsonResponse({ error: "Share reservation is missing or expired." }, 404);
  const uploadId = url.searchParams.get("uploadId");
  if (!uploadId || uploadId.length > MAX_UPLOAD_ID_LENGTH) return jsonResponse({ error: "Invalid multipart upload ID." }, 400);
  const body = await readJson(request);
  const expectedParts = Math.ceil(share.video_size_bytes / PART_SIZE);
  if (!body || !Array.isArray(body.parts) || body.parts.length !== expectedParts || body.parts.some(
    (part, index) => part.partNumber !== index + 1 || typeof part.etag !== "string" || part.etag.length > 256
  )) return jsonResponse({ error: "The uploaded parts are incomplete or invalid." }, 400);
  const upload = env2.MEDIA_BUCKET.resumeMultipartUpload(share.video_path, uploadId);
  const object = await upload.complete(body.parts);
  if (object.size !== share.video_size_bytes) {
    await env2.MEDIA_BUCKET.delete(share.video_path);
    return jsonResponse({ error: "The uploaded video size did not match its reservation." }, 400);
  }
  return jsonResponse({ size: object.size });
}
__name(handleCompleteMultipart, "handleCompleteMultipart");
async function handleUploadThumbnail(request, env2, shareId, userId, token) {
  const share = await getOwnedShare(shareId, userId, token, env2);
  if (!share) return jsonResponse({ error: "Share reservation is missing or expired." }, 404);
  if (request.headers.get("content-type")?.split(";")[0] !== "image/jpeg") {
    return jsonResponse({ error: "Thumbnails must be JPEG images." }, 415);
  }
  const body = await readLimitedBody(request, MAX_THUMBNAIL_SIZE);
  if (body.byteLength === 0) return jsonResponse({ error: "The thumbnail is empty." }, 400);
  await env2.MEDIA_BUCKET.put(share.thumbnail_path, body, {
    httpMetadata: {
      contentType: "image/jpeg",
      cacheControl: "public, max-age=60"
    },
    customMetadata: { shareId: share.id, ownerId: userId }
  });
  return jsonResponse({ uploaded: true });
}
__name(handleUploadThumbnail, "handleUploadThumbnail");
async function handleAbortMultipart(env2, share, url) {
  const uploadId = url.searchParams.get("uploadId");
  if (!uploadId || uploadId.length > MAX_UPLOAD_ID_LENGTH) return jsonResponse({ error: "Invalid multipart upload ID." }, 400);
  await env2.MEDIA_BUCKET.resumeMultipartUpload(share.video_path, uploadId).abort();
  return new Response(null, { status: 204 });
}
__name(handleAbortMultipart, "handleAbortMultipart");
async function handleDeleteAssets(share, env2) {
  await env2.MEDIA_BUCKET.delete([share.video_path, share.thumbnail_path]);
  return new Response(null, { status: 204 });
}
__name(handleDeleteAssets, "handleDeleteAssets");
async function handleExpiredDelete(request, env2) {
  if (!env2.R2_CLEANUP_SECRET) {
    console.error("R2 cleanup is missing its shared secret.");
    return jsonResponse({ error: "R2 cleanup is not configured." }, 500);
  }
  if (request.headers.get("authorization") !== `Bearer ${env2.R2_CLEANUP_SECRET}`) {
    return jsonResponse({ error: "Unauthorized." }, 401);
  }
  const body = await readJson(request);
  if (!body || !Array.isArray(body.shares) || body.shares.length > 500) {
    return jsonResponse({ error: "Invalid expired-share cleanup request." }, 400);
  }
  const keys = [];
  for (const share of body.shares) {
    if (share.storage_provider !== "r2" || !validSharePaths(share)) {
      return jsonResponse({ error: "Cleanup request contains an invalid R2 share." }, 400);
    }
    keys.push(share.video_path, share.thumbnail_path);
  }
  if (keys.length > 0) await env2.MEDIA_BUCKET.delete(keys);
  return jsonResponse({ deleted: body.shares.length });
}
__name(handleExpiredDelete, "handleExpiredDelete");
async function routeRequest(request, env2) {
  const url = new URL(request.url);
  if (request.method === "OPTIONS") {
    if (isPublicMediaCorsRequest(request)) return new Response(null, { status: 204 });
    const origin = request.headers.get("origin");
    if (!origin || !env2.ALLOWED_ORIGINS.split(",").map((value) => value.trim()).includes(origin)) {
      return jsonResponse({ error: "Origin is not allowed." }, 403);
    }
    return new Response(null, { status: 204 });
  }
  if (url.pathname === "/internal/delete-expired" && request.method === "POST") {
    return handleExpiredDelete(request, env2);
  }
  const sharePageMatch = /^\/share\/([0-9a-f-]{36})\/?$/.exec(url.pathname);
  if (sharePageMatch) return handlePublicSharePage(request, env2, sharePageMatch[1]);
  const mediaMatch = /^\/media\/([0-9a-f-]{36})\/(video|thumbnail)$/.exec(url.pathname);
  if (mediaMatch) return handlePublicMedia(request, env2, mediaMatch[1], mediaMatch[2]);
  const shareMatch = /^\/api\/shares\/([0-9a-f-]{36})(?:\/(video\/multipart|video\/part|video\/complete|video\/abort|thumbnail|assets))?$/.exec(url.pathname);
  if (!shareMatch) return jsonResponse({ error: "Not found." }, 404);
  const user = await getAuthenticatedUser(request, env2);
  if (!user) return jsonResponse({ error: "A valid Supabase session is required." }, 401);
  const [, shareId, action] = shareMatch;
  if (request.method === "POST" && action === "video/multipart") {
    return handleCreateMultipart(env2, shareId, user.id, user.token);
  }
  if (request.method === "PUT" && action === "video/part") {
    return handleUploadPart(request, env2, shareId, user.id, user.token, url);
  }
  if (request.method === "POST" && action === "video/complete") {
    return handleCompleteMultipart(request, env2, shareId, user.id, user.token, url);
  }
  if (request.method === "DELETE" && action === "video/abort") {
    const share = await getOwnedShare(shareId, user.id, user.token, env2, true);
    if (!share) return jsonResponse({ error: "Share reservation was not found." }, 404);
    return handleAbortMultipart(env2, share, url);
  }
  if (request.method === "PUT" && action === "thumbnail") {
    return handleUploadThumbnail(request, env2, shareId, user.id, user.token);
  }
  if (request.method === "DELETE" && action === "assets") {
    const share = await getOwnedShare(shareId, user.id, user.token, env2, true);
    if (!share) return jsonResponse({ error: "Share reservation was not found." }, 404);
    return handleDeleteAssets(share, env2);
  }
  return jsonResponse({ error: "Method not allowed." }, 405);
}
__name(routeRequest, "routeRequest");
var worker_default = {
  async fetch(request, env2) {
    try {
      return withCors(await routeRequest(request, env2), request, env2);
    } catch (error3) {
      console.error("R2 media request failed:", error3);
      return withCors(
        jsonResponse({ error: error3 instanceof Error ? error3.message : "R2 media request failed." }, 500),
        request,
        env2
      );
    }
  }
};

// ../../../node_modules/wrangler/templates/middleware/middleware-ensure-req-body-drained.ts
var drainBody = /* @__PURE__ */ __name(async (request, env2, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env2);
  } finally {
    try {
      if (request.body !== null && !request.bodyUsed) {
        const reader = request.body.getReader();
        while (!(await reader.read()).done) {
        }
      }
    } catch (e) {
      console.error("Failed to drain the unused request body.", e);
    }
  }
}, "drainBody");
var middleware_ensure_req_body_drained_default = drainBody;

// ../../../node_modules/wrangler/templates/middleware/middleware-miniflare3-json-error.ts
function reduceError(e) {
  return {
    name: e?.name,
    message: e?.message ?? String(e),
    stack: e?.stack,
    cause: e?.cause === void 0 ? void 0 : reduceError(e.cause)
  };
}
__name(reduceError, "reduceError");
var jsonError = /* @__PURE__ */ __name(async (request, env2, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env2);
  } catch (e) {
    const error3 = reduceError(e);
    const body = JSON.stringify(error3);
    const headers = {
      "Content-Type": "application/json",
      "MF-Experimental-Error-Stack": "true"
    };
    const encoded = encodeURIComponent(body);
    if (encoded.length <= 8192) {
      headers["MF-Experimental-Error-Stack-Payload"] = encoded;
    }
    return new Response(body, { status: 500, headers });
  }
}, "jsonError");
var middleware_miniflare3_json_error_default = jsonError;

// ../../../.wrangler/tmp/bundle-h8o6r4/middleware-insertion-facade.js
var __INTERNAL_WRANGLER_MIDDLEWARE__ = [
  middleware_ensure_req_body_drained_default,
  middleware_miniflare3_json_error_default
];
var middleware_insertion_facade_default = worker_default;

// ../../../node_modules/wrangler/templates/middleware/common.ts
var __facade_middleware__ = [];
function __facade_register__(...args) {
  __facade_middleware__.push(...args.flat());
}
__name(__facade_register__, "__facade_register__");
function __facade_invokeChain__(request, env2, ctx, dispatch, middlewareChain) {
  const [head, ...tail] = middlewareChain;
  const middlewareCtx = {
    dispatch,
    next(newRequest, newEnv) {
      return __facade_invokeChain__(newRequest, newEnv, ctx, dispatch, tail);
    }
  };
  return head(request, env2, ctx, middlewareCtx);
}
__name(__facade_invokeChain__, "__facade_invokeChain__");
function __facade_invoke__(request, env2, ctx, dispatch, finalMiddleware) {
  return __facade_invokeChain__(request, env2, ctx, dispatch, [
    ...__facade_middleware__,
    finalMiddleware
  ]);
}
__name(__facade_invoke__, "__facade_invoke__");

// ../../../.wrangler/tmp/bundle-h8o6r4/middleware-loader.entry.ts
var __Facade_ScheduledController__ = class ___Facade_ScheduledController__ {
  constructor(scheduledTime, cron, noRetry) {
    this.scheduledTime = scheduledTime;
    this.cron = cron;
    this.#noRetry = noRetry;
  }
  scheduledTime;
  cron;
  static {
    __name(this, "__Facade_ScheduledController__");
  }
  #noRetry;
  noRetry() {
    if (!(this instanceof ___Facade_ScheduledController__)) {
      throw new TypeError("Illegal invocation");
    }
    this.#noRetry();
  }
};
function wrapExportedHandler(worker) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return worker;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  const fetchDispatcher = /* @__PURE__ */ __name(function(request, env2, ctx) {
    if (worker.fetch === void 0) {
      throw new Error("Handler does not export a fetch() function.");
    }
    return worker.fetch(request, env2, ctx);
  }, "fetchDispatcher");
  return {
    ...worker,
    fetch(request, env2, ctx) {
      const dispatcher = /* @__PURE__ */ __name(function(type, init) {
        if (type === "scheduled" && worker.scheduled !== void 0) {
          const controller = new __Facade_ScheduledController__(
            Date.now(),
            init.cron ?? "",
            () => {
            }
          );
          return worker.scheduled(controller, env2, ctx);
        }
      }, "dispatcher");
      return __facade_invoke__(request, env2, ctx, dispatcher, fetchDispatcher);
    }
  };
}
__name(wrapExportedHandler, "wrapExportedHandler");
function wrapWorkerEntrypoint(klass) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return klass;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  return class extends klass {
    #fetchDispatcher = /* @__PURE__ */ __name((request, env2, ctx) => {
      this.env = env2;
      this.ctx = ctx;
      if (super.fetch === void 0) {
        throw new Error("Entrypoint class does not define a fetch() function.");
      }
      return super.fetch(request);
    }, "#fetchDispatcher");
    #dispatcher = /* @__PURE__ */ __name((type, init) => {
      if (type === "scheduled" && super.scheduled !== void 0) {
        const controller = new __Facade_ScheduledController__(
          Date.now(),
          init.cron ?? "",
          () => {
          }
        );
        return super.scheduled(controller);
      }
    }, "#dispatcher");
    fetch(request) {
      return __facade_invoke__(
        request,
        this.env,
        this.ctx,
        this.#dispatcher,
        this.#fetchDispatcher
      );
    }
  };
}
__name(wrapWorkerEntrypoint, "wrapWorkerEntrypoint");
var WRAPPED_ENTRY;
if (typeof middleware_insertion_facade_default === "object") {
  WRAPPED_ENTRY = wrapExportedHandler(middleware_insertion_facade_default);
} else if (typeof middleware_insertion_facade_default === "function") {
  WRAPPED_ENTRY = wrapWorkerEntrypoint(middleware_insertion_facade_default);
}
var middleware_loader_entry_default = WRAPPED_ENTRY;
export {
  __INTERNAL_WRANGLER_MIDDLEWARE__,
  middleware_loader_entry_default as default
};
//# sourceMappingURL=bundledWorker-0.032009839053127154.mjs.map
