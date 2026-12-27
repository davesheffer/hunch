import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  isNewerVersion,
  parseJsonc,
  readConfig,
  withServedDatabase,
  withoutBom,
  writeFileAtomic
} from "./shared-RWKPHUUC.js";
import {
  HOOK_LAUNCHER_FILE,
  HUNCH_PACKAGE_NAME,
  HUNCH_VERSION,
  hunchPaths
} from "./shared-HPYIBHL7.js";
import {
  __commonJS,
  __require
} from "./shared-WKMBDISR.js";

// node_modules/isexe/windows.js
var require_windows = __commonJS({
  "node_modules/isexe/windows.js"(exports, module) {
    module.exports = isexe;
    isexe.sync = sync;
    var fs = __require("fs");
    function checkPathExt(path, options) {
      var pathext = options.pathExt !== void 0 ? options.pathExt : process.env.PATHEXT;
      if (!pathext) {
        return true;
      }
      pathext = pathext.split(";");
      if (pathext.indexOf("") !== -1) {
        return true;
      }
      for (var i = 0; i < pathext.length; i++) {
        var p = pathext[i].toLowerCase();
        if (p && path.substr(-p.length).toLowerCase() === p) {
          return true;
        }
      }
      return false;
    }
    function checkStat(stat, path, options) {
      if (!stat.isSymbolicLink() && !stat.isFile()) {
        return false;
      }
      return checkPathExt(path, options);
    }
    function isexe(path, options, cb) {
      fs.stat(path, function(er, stat) {
        cb(er, er ? false : checkStat(stat, path, options));
      });
    }
    function sync(path, options) {
      return checkStat(fs.statSync(path), path, options);
    }
  }
});

// node_modules/isexe/mode.js
var require_mode = __commonJS({
  "node_modules/isexe/mode.js"(exports, module) {
    module.exports = isexe;
    isexe.sync = sync;
    var fs = __require("fs");
    function isexe(path, options, cb) {
      fs.stat(path, function(er, stat) {
        cb(er, er ? false : checkStat(stat, options));
      });
    }
    function sync(path, options) {
      return checkStat(fs.statSync(path), options);
    }
    function checkStat(stat, options) {
      return stat.isFile() && checkMode(stat, options);
    }
    function checkMode(stat, options) {
      var mod = stat.mode;
      var uid = stat.uid;
      var gid = stat.gid;
      var myUid = options.uid !== void 0 ? options.uid : process.getuid && process.getuid();
      var myGid = options.gid !== void 0 ? options.gid : process.getgid && process.getgid();
      var u = parseInt("100", 8);
      var g = parseInt("010", 8);
      var o = parseInt("001", 8);
      var ug = u | g;
      var ret = mod & o || mod & g && gid === myGid || mod & u && uid === myUid || mod & ug && myUid === 0;
      return ret;
    }
  }
});

// node_modules/isexe/index.js
var require_isexe = __commonJS({
  "node_modules/isexe/index.js"(exports, module) {
    var fs = __require("fs");
    var core;
    if (process.platform === "win32" || global.TESTING_WINDOWS) {
      core = require_windows();
    } else {
      core = require_mode();
    }
    module.exports = isexe;
    isexe.sync = sync;
    function isexe(path, options, cb) {
      if (typeof options === "function") {
        cb = options;
        options = {};
      }
      if (!cb) {
        if (typeof Promise !== "function") {
          throw new TypeError("callback not provided");
        }
        return new Promise(function(resolve3, reject) {
          isexe(path, options || {}, function(er, is) {
            if (er) {
              reject(er);
            } else {
              resolve3(is);
            }
          });
        });
      }
      core(path, options || {}, function(er, is) {
        if (er) {
          if (er.code === "EACCES" || options && options.ignoreErrors) {
            er = null;
            is = false;
          }
        }
        cb(er, is);
      });
    }
    function sync(path, options) {
      try {
        return core.sync(path, options || {});
      } catch (er) {
        if (options && options.ignoreErrors || er.code === "EACCES") {
          return false;
        } else {
          throw er;
        }
      }
    }
  }
});

// node_modules/which/which.js
var require_which = __commonJS({
  "node_modules/which/which.js"(exports, module) {
    var isWindows = process.platform === "win32" || process.env.OSTYPE === "cygwin" || process.env.OSTYPE === "msys";
    var path = __require("path");
    var COLON = isWindows ? ";" : ":";
    var isexe = require_isexe();
    var getNotFoundError = (cmd) => Object.assign(new Error(`not found: ${cmd}`), { code: "ENOENT" });
    var getPathInfo = (cmd, opt) => {
      const colon = opt.colon || COLON;
      const pathEnv = cmd.match(/\//) || isWindows && cmd.match(/\\/) ? [""] : [
        // windows always checks the cwd first
        ...isWindows ? [process.cwd()] : [],
        ...(opt.path || process.env.PATH || /* istanbul ignore next: very unusual */
        "").split(colon)
      ];
      const pathExtExe = isWindows ? opt.pathExt || process.env.PATHEXT || ".EXE;.CMD;.BAT;.COM" : "";
      const pathExt = isWindows ? pathExtExe.split(colon) : [""];
      if (isWindows) {
        if (cmd.indexOf(".") !== -1 && pathExt[0] !== "")
          pathExt.unshift("");
      }
      return {
        pathEnv,
        pathExt,
        pathExtExe
      };
    };
    var which = (cmd, opt, cb) => {
      if (typeof opt === "function") {
        cb = opt;
        opt = {};
      }
      if (!opt)
        opt = {};
      const { pathEnv, pathExt, pathExtExe } = getPathInfo(cmd, opt);
      const found = [];
      const step = (i) => new Promise((resolve3, reject) => {
        if (i === pathEnv.length)
          return opt.all && found.length ? resolve3(found) : reject(getNotFoundError(cmd));
        const ppRaw = pathEnv[i];
        const pathPart = /^".*"$/.test(ppRaw) ? ppRaw.slice(1, -1) : ppRaw;
        const pCmd = path.join(pathPart, cmd);
        const p = !pathPart && /^\.[\\\/]/.test(cmd) ? cmd.slice(0, 2) + pCmd : pCmd;
        resolve3(subStep(p, i, 0));
      });
      const subStep = (p, i, ii) => new Promise((resolve3, reject) => {
        if (ii === pathExt.length)
          return resolve3(step(i + 1));
        const ext = pathExt[ii];
        isexe(p + ext, { pathExt: pathExtExe }, (er, is) => {
          if (!er && is) {
            if (opt.all)
              found.push(p + ext);
            else
              return resolve3(p + ext);
          }
          return resolve3(subStep(p, i, ii + 1));
        });
      });
      return cb ? step(0).then((res) => cb(null, res), cb) : step(0);
    };
    var whichSync = (cmd, opt) => {
      opt = opt || {};
      const { pathEnv, pathExt, pathExtExe } = getPathInfo(cmd, opt);
      const found = [];
      for (let i = 0; i < pathEnv.length; i++) {
        const ppRaw = pathEnv[i];
        const pathPart = /^".*"$/.test(ppRaw) ? ppRaw.slice(1, -1) : ppRaw;
        const pCmd = path.join(pathPart, cmd);
        const p = !pathPart && /^\.[\\\/]/.test(cmd) ? cmd.slice(0, 2) + pCmd : pCmd;
        for (let j = 0; j < pathExt.length; j++) {
          const cur = p + pathExt[j];
          try {
            const is = isexe.sync(cur, { pathExt: pathExtExe });
            if (is) {
              if (opt.all)
                found.push(cur);
              else
                return cur;
            }
          } catch (ex) {
          }
        }
      }
      if (opt.all && found.length)
        return found;
      if (opt.nothrow)
        return null;
      throw getNotFoundError(cmd);
    };
    module.exports = which;
    which.sync = whichSync;
  }
});

// node_modules/path-key/index.js
var require_path_key = __commonJS({
  "node_modules/path-key/index.js"(exports, module) {
    "use strict";
    var pathKey = (options = {}) => {
      const environment = options.env || process.env;
      const platform = options.platform || process.platform;
      if (platform !== "win32") {
        return "PATH";
      }
      return Object.keys(environment).reverse().find((key) => key.toUpperCase() === "PATH") || "Path";
    };
    module.exports = pathKey;
    module.exports.default = pathKey;
  }
});

// node_modules/cross-spawn/lib/util/resolveCommand.js
var require_resolveCommand = __commonJS({
  "node_modules/cross-spawn/lib/util/resolveCommand.js"(exports, module) {
    "use strict";
    var path = __require("path");
    var which = require_which();
    var getPathKey = require_path_key();
    function getPathExt(env) {
      const key = Object.keys(env).find((name) => name.toUpperCase() === "PATHEXT");
      return key ? env[key] : void 0;
    }
    function resolveCommandAttempt(parsed, withoutPathExt) {
      const env = parsed.options.env || process.env;
      const cwd = process.cwd();
      const hasCustomCwd = parsed.options.cwd != null;
      const shouldSwitchCwd = hasCustomCwd && process.chdir !== void 0 && !process.chdir.disabled;
      if (shouldSwitchCwd) {
        try {
          process.chdir(parsed.options.cwd);
        } catch (err) {
        }
      }
      let resolved;
      try {
        resolved = which.sync(parsed.command, {
          path: env[getPathKey({ env })],
          pathExt: withoutPathExt ? path.delimiter : getPathExt(env)
        });
      } catch (e) {
      } finally {
        if (shouldSwitchCwd) {
          process.chdir(cwd);
        }
      }
      if (resolved) {
        resolved = path.resolve(hasCustomCwd ? parsed.options.cwd : "", resolved);
      }
      return resolved;
    }
    function resolveCommand(parsed) {
      return resolveCommandAttempt(parsed) || resolveCommandAttempt(parsed, true);
    }
    module.exports = resolveCommand;
  }
});

// node_modules/cross-spawn/lib/util/escape.js
var require_escape = __commonJS({
  "node_modules/cross-spawn/lib/util/escape.js"(exports, module) {
    "use strict";
    var metaCharsRegExp = /([()\][!^"`<>&|;, *?])/g;
    var lineBreakRegExp = /[\r\n]/;
    function assertNoLineBreaks(arg) {
      if (lineBreakRegExp.test(arg)) {
        throw new TypeError("The command and its arguments cannot contain line breaks when executed through cmd.exe");
      }
    }
    function escapePercent(arg) {
      return arg.replace(/%/g, "%%cd:~,%");
    }
    function quoteArgument(arg, escapedQuote) {
      let quoted = '"';
      let backslashes = 0;
      for (const char of arg) {
        if (char === "\\") {
          backslashes += 1;
          continue;
        }
        if (char === '"') {
          quoted += "\\".repeat(backslashes * 2) + escapedQuote;
        } else {
          quoted += "\\".repeat(backslashes) + char;
        }
        backslashes = 0;
      }
      return `${quoted}${"\\".repeat(backslashes * 2)}"`;
    }
    function escapeCommand(arg) {
      assertNoLineBreaks(arg);
      return `"${escapePercent(arg)}"`;
    }
    function escapeArgument(arg) {
      arg = `${arg}`;
      assertNoLineBreaks(arg);
      arg = quoteArgument(arg, '\\"');
      arg = escapePercent(arg.replace(metaCharsRegExp, "^$1"));
      return arg;
    }
    function escapeBatchCommand(arg) {
      assertNoLineBreaks(arg);
      return `"${escapePercent(arg)}"`;
    }
    function escapeBatchArgument(arg) {
      arg = `${arg}`;
      assertNoLineBreaks(arg);
      return escapePercent(quoteArgument(arg, '""'));
    }
    module.exports.command = escapeCommand;
    module.exports.argument = escapeArgument;
    module.exports.batchCommand = escapeBatchCommand;
    module.exports.batchArgument = escapeBatchArgument;
  }
});

// node_modules/shebang-regex/index.js
var require_shebang_regex = __commonJS({
  "node_modules/shebang-regex/index.js"(exports, module) {
    "use strict";
    module.exports = /^#!(.*)/;
  }
});

// node_modules/shebang-command/index.js
var require_shebang_command = __commonJS({
  "node_modules/shebang-command/index.js"(exports, module) {
    "use strict";
    var shebangRegex = require_shebang_regex();
    module.exports = (string = "") => {
      const match = string.match(shebangRegex);
      if (!match) {
        return null;
      }
      const [path, argument] = match[0].replace(/#! ?/, "").split(" ");
      const binary = path.split("/").pop();
      if (binary === "env") {
        return argument;
      }
      return argument ? `${binary} ${argument}` : binary;
    };
  }
});

// node_modules/cross-spawn/lib/util/readShebang.js
var require_readShebang = __commonJS({
  "node_modules/cross-spawn/lib/util/readShebang.js"(exports, module) {
    "use strict";
    var fs = __require("fs");
    var shebangCommand = require_shebang_command();
    function readShebang(command) {
      const size = 150;
      const buffer = Buffer.alloc(size);
      let fd;
      try {
        fd = fs.openSync(command, "r");
        fs.readSync(fd, buffer, 0, size, 0);
      } catch (e) {
      } finally {
        if (fd !== void 0) {
          try {
            fs.closeSync(fd);
          } catch (e) {
          }
        }
      }
      return shebangCommand(buffer.toString());
    }
    module.exports = readShebang;
  }
});

// node_modules/cross-spawn/lib/parse.js
var require_parse = __commonJS({
  "node_modules/cross-spawn/lib/parse.js"(exports, module) {
    "use strict";
    var path = __require("path");
    var resolveCommand = require_resolveCommand();
    var escape = require_escape();
    var readShebang = require_readShebang();
    var isWin = process.platform === "win32";
    var isExecutableRegExp = /\.(?:com|exe)$/i;
    var isBatchFileRegExp = /\.(?:bat|cmd)$/i;
    var trailingDotsAndSpacesRegExp = /[.\s]+$/;
    function detectShebang(parsed) {
      parsed.file = resolveCommand(parsed);
      const shebang = parsed.file && readShebang(parsed.file);
      if (shebang) {
        parsed.args.unshift(parsed.file);
        parsed.command = shebang;
        return resolveCommand(parsed);
      }
      return parsed.file;
    }
    function isBatchFile(parsed, commandFile) {
      if (commandFile) {
        return isBatchFileRegExp.test(commandFile.replace(trailingDotsAndSpacesRegExp, ""));
      }
      const command = parsed.command.replace(trailingDotsAndSpacesRegExp, "");
      const file = command !== parsed.command ? resolveCommand(Object.assign({}, parsed, { command })) : null;
      return isBatchFileRegExp.test(file || command);
    }
    function parseNonShell(parsed) {
      if (!isWin) {
        return parsed;
      }
      parsed.command = parsed.command.replace(/"/g, "");
      const commandFile = detectShebang(parsed);
      const needsShell = !isExecutableRegExp.test(commandFile);
      if (parsed.options.forceShell || needsShell) {
        parsed.command = path.normalize(parsed.command);
        if (isBatchFile(parsed, commandFile)) {
          parsed.command = escape.batchCommand(commandFile ? path.normalize(commandFile) : parsed.command);
          parsed.args = parsed.args.map((arg) => escape.batchArgument(arg));
        } else {
          parsed.command = escape.command(parsed.command);
          parsed.args = parsed.args.map((arg) => escape.argument(arg));
        }
        const shellCommand = [parsed.command].concat(parsed.args).join(" ");
        parsed.args = ["/d", "/e:on", "/v:off", "/s", "/c", `"${shellCommand}"`];
        parsed.command = process.env.comspec || "cmd.exe";
        parsed.options.windowsVerbatimArguments = true;
      }
      return parsed;
    }
    function parse2(command, args, options) {
      if (args && !Array.isArray(args)) {
        options = args;
        args = null;
      }
      args = args ? args.slice(0) : [];
      options = Object.assign({}, options);
      const parsed = {
        command,
        args,
        options,
        file: void 0,
        original: {
          command,
          args
        }
      };
      return options.shell ? parsed : parseNonShell(parsed);
    }
    module.exports = parse2;
  }
});

// node_modules/cross-spawn/lib/enoent.js
var require_enoent = __commonJS({
  "node_modules/cross-spawn/lib/enoent.js"(exports, module) {
    "use strict";
    var isWin = process.platform === "win32";
    function notFoundError(original, syscall) {
      return Object.assign(new Error(`${syscall} ${original.command} ENOENT`), {
        code: "ENOENT",
        errno: "ENOENT",
        syscall: `${syscall} ${original.command}`,
        path: original.command,
        spawnargs: original.args
      });
    }
    function hookChildProcess(cp, parsed) {
      if (!isWin) {
        return;
      }
      const originalEmit = cp.emit;
      cp.emit = function(name, arg1) {
        if (name === "exit") {
          const err = verifyENOENT(arg1, parsed);
          if (err) {
            return originalEmit.call(cp, "error", err);
          }
        }
        return originalEmit.apply(cp, arguments);
      };
    }
    function verifyENOENT(status, parsed) {
      if (isWin && status === 1 && !parsed.file) {
        return notFoundError(parsed.original, "spawn");
      }
      return null;
    }
    function verifyENOENTSync(status, parsed) {
      if (isWin && status === 1 && !parsed.file) {
        return notFoundError(parsed.original, "spawnSync");
      }
      return null;
    }
    module.exports = {
      hookChildProcess,
      verifyENOENT,
      verifyENOENTSync,
      notFoundError
    };
  }
});

// node_modules/cross-spawn/index.js
var require_cross_spawn = __commonJS({
  "node_modules/cross-spawn/index.js"(exports, module) {
    "use strict";
    var cp = __require("child_process");
    var parse2 = require_parse();
    var enoent = require_enoent();
    function spawn(command, args, options) {
      const parsed = parse2(command, args, options);
      const spawned = cp.spawn(parsed.command, parsed.args, parsed.options);
      enoent.hookChildProcess(spawned, parsed);
      return spawned;
    }
    function spawnSync2(command, args, options) {
      const parsed = parse2(command, args, options);
      const result = cp.spawnSync(parsed.command, parsed.args, parsed.options);
      result.error = result.error || enoent.verifyENOENTSync(result.status, parsed);
      return result;
    }
    module.exports = spawn;
    module.exports.spawn = spawn;
    module.exports.sync = spawnSync2;
    module.exports._parse = parse2;
    module.exports._enoent = enoent;
  }
});

// src/integrations/hookLauncher.ts
import { existsSync, lstatSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
var LEGACY_HOOK_LAUNCHER_FILE = ".hunch/hook-launch.cjs";
var HOOK_LAUNCHER_MARKER = "hunch:hook-launcher";
function bootstrapRunsLauncher(text) {
  return text.includes(HOOK_LAUNCHER_MARKER);
}
function declaredLauncherPin(text) {
  return /^const PIN = "([^"]+)";\r?$/m.exec(text)?.[1] ?? null;
}
function ownsLauncherText(text) {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/, 2);
  return lines.some((line) => line === `// ${HOOK_LAUNCHER_MARKER}` || line.startsWith(`// ${HOOK_LAUNCHER_MARKER} `));
}
var npxSpec = (version) => `hunch-exact@npm:${HUNCH_PACKAGE_NAME}@${version}`;
function npxFallbackJs(version) {
  return `var N=P.dirname(process.execPath),c=e.HUNCH_HOOK_NPX_CLI||[P.join(N,'node_modules','npm','bin','npx-cli.js'),P.join(N,'..','lib','node_modules','npm','bin','npx-cli.js')].filter(F.existsSync)[0],A=['-y','--package=${npxSpec(version)}','hunch'].concat(a),C=require('child_process'),r=c?C.spawnSync(process.execPath,[c].concat(A),{stdio:'inherit',windowsHide:true}):C.spawnSync('npx '+A.join(' '),{stdio:'inherit',shell:true,windowsHide:true,env:Object.assign({},e,{NoDefaultCurrentDirectoryInExePath:'1'})});process.exitCode=r.status==null?1:r.status;`;
}
function npxFallbackJsV3(version) {
  return `var N=P.dirname(process.execPath),c=e.HUNCH_HOOK_NPX_CLI||[P.join(N,'node_modules','npm','bin','npx-cli.js'),P.join(N,'..','lib','node_modules','npm','bin','npx-cli.js')].filter(F.existsSync)[0],A=['-y','--package=${npxSpec(version)}','hunch'].concat(a),C=require('child_process'),U=Number(e.HUNCH_HOOK_NPX_TIMEOUT_MS),U=U>0&&U<2147483648?Math.floor(U):0,r=c?C.spawnSync(process.execPath,[c].concat(A),{stdio:'inherit',windowsHide:true,timeout:U||undefined}):C.spawnSync('npx '+A.join(' '),{stdio:'inherit',shell:true,windowsHide:true,timeout:U||undefined,env:Object.assign({},e,{NoDefaultCurrentDirectoryInExePath:'1'})});if(r.error||r.signal||(r.status==0||r.status==2)==false){var W=r.error?(r.error.code=='ETIMEDOUT'?'timed out':r.error.message):r.signal?'timed out or killed by '+r.signal:'exit '+r.status,M='hunch hook: could not run Hunch through npx ('+W+'); this call ran without Hunch checks. Run npx @davesheffer/hunch@${version} init in the repo (writes .claude/hunch-hook-launch.cjs) or install @davesheffer/hunch@${version} to warm the cache.';process.stderr.write(M+String.fromCharCode(10));process.stdout.write(JSON.stringify({systemMessage:M})+String.fromCharCode(10));process.exitCode=0}else process.exitCode=r.status;`;
}
function hookBootstrapV1(version) {
  return `(function(){var e=process.env,P=require('path'),F=require('fs'),a=process.argv.slice(1),d=e.CLAUDE_PROJECT_DIR,o=0;try{var L=P.join(d,'.hunch','hook-launch.cjs');if(d&&F.readFileSync(L,'utf8').indexOf('${HOOK_LAUNCHER_MARKER}')>=0){process.argv=[process.argv[0],L].concat(a);o=1;require(L)}}catch(x){o=o?2:0}if(o<1){${npxFallbackJs(version)}}else if(o>1){process.stderr.write('hunch hook launcher failed to load; using npx'+String.fromCharCode(10));${npxFallbackJs(version)}}})()`;
}
function hookBootstrap(version = HUNCH_VERSION) {
  return hookBootstrapV1(version).replace("P.join(d,'.hunch','hook-launch.cjs')", "P.join(d,'.claude','hunch-hook-launch.cjs')");
}
function hookBootstrapV3(version = HUNCH_VERSION) {
  return hookBootstrap(version).split(npxFallbackJs(version)).join(npxFallbackJsV3(version));
}
var BOOTSTRAP_SHAPES = [hookBootstrapV1, hookBootstrap, hookBootstrapV3];
function claudeHookLauncherCommand(version = HUNCH_VERSION) {
  return `node -e "${hookBootstrapV3(version)}" hook`;
}
var CLAUDE_HOOK_LAUNCHER_COMMAND = claudeHookLauncherCommand();
var VERSION_SLOT = "0.0.0-hunch-version-slot";
var escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
var LAUNCHER_COMMAND_RES = BOOTSTRAP_SHAPES.map((shape) => new RegExp(
  `^\\s*${escapeRe(`node -e "${shape(VERSION_SLOT)}" hook`).split(escapeRe(VERSION_SLOT)).join("[0-9A-Za-z.+-]+")}\\s*$`
));
function isLauncherHookCommand(command) {
  return LAUNCHER_COMMAND_RES.some((re) => re.test(command));
}
function isShape1LauncherHookCommand(command) {
  return LAUNCHER_COMMAND_RES[0].test(command);
}
function isLegacyLauncherHookCommand(command) {
  return LAUNCHER_COMMAND_RES.slice(0, -1).some((re) => re.test(command));
}
function renderHookLauncher(version = HUNCH_VERSION) {
  return `#!/usr/bin/env node
// ${HOOK_LAUNCHER_MARKER} ${version} (generated by \`hunch init\`; commit this file; delete this line to take ownership)
// Runs the installed Hunch CLI whose version is exactly the pin; otherwise the pinned npx command.
"use strict";
const PIN = ${JSON.stringify(version)};
const NAME = ${JSON.stringify(HUNCH_PACKAGE_NAME)};
const e = process.env;
const P = require("path");
const F = require("fs");
const os = require("os");
const a = process.argv.slice(2);
const win = process.platform === "win32";
// Loaded by the node -e bootstrap, execArgv holds ["-e", <bootstrap>]; a CLI that re-spawns
// itself with [...process.execArgv, entry, ...] would run the bootstrap instead. Drop eval flags.
{
  const keep = [];
  for (let i = 0; i < process.execArgv.length; i++) {
    const v = process.execArgv[i];
    if (v === "-e" || v === "--eval" || v === "-p" || v === "--print" || v === "-pe") { i++; continue; }
    if (/^--(?:eval|print)=/.test(v)) continue;
    keep.push(v);
  }
  process.execArgv = keep;
}

// A real installed copy only: a symlinked or npm-linked package dir may hold unpublished code.
function entryIn(dir) {
  try {
    if (F.lstatSync(dir).isSymbolicLink()) return null;
    if (!F.realpathSync(dir).split(/[\\\\/]+/).includes("node_modules")) return null;
    const pkg = JSON.parse(F.readFileSync(P.join(dir, "package.json"), "utf8"));
    if (!pkg || pkg.name !== NAME || pkg.version !== PIN) return null;
    const bin = pkg.bin && typeof pkg.bin === "object" ? pkg.bin.hunch : pkg.bin;
    const entry = P.resolve(dir, typeof bin === "string" ? bin : "dist/cli/index.js");
    return F.statSync(entry).isFile() ? entry : null;
  } catch { return null; }
}

// npx's own cache first: it only ever holds published tarballs.
function candidates() {
  const dirs = [];
  const cache = e.npm_config_cache || (win
    ? P.join(e.LOCALAPPDATA || P.join(os.homedir(), "AppData", "Local"), "npm-cache")
    : P.join(os.homedir(), ".npm"));
  try {
    for (const h of F.readdirSync(P.join(cache, "_npx"))) {
      const nm = P.join(cache, "_npx", h, "node_modules");
      dirs.push(P.join(nm, "hunch-exact"), P.join(nm, "@davesheffer", "hunch"));
    }
  } catch { /* no npx cache */ }
  const roots = [P.join(__dirname, "..", "node_modules")];
  const globalModules = (prefix) => win ? P.join(prefix, "node_modules") : P.join(prefix, "lib", "node_modules");
  if (e.npm_config_prefix) roots.push(globalModules(e.npm_config_prefix));
  roots.push(globalModules(win ? P.dirname(process.execPath) : P.join(P.dirname(process.execPath), "..")));
  if (win && e.APPDATA) roots.push(P.join(e.APPDATA, "npm", "node_modules"));
  return dirs.concat(roots.map((r) => P.join(r, "@davesheffer", "hunch")));
}

function viaNpx() {
  try { ${npxFallbackJsV3(version)} } catch (x) {
    const m = "hunch hook: could not run Hunch through npx (" + (x && x.message ? x.message : String(x)) + "); this call ran without Hunch checks.";
    process.stderr.write(m + "\\n");
    process.stdout.write(JSON.stringify({ systemMessage: m }) + "\\n");
    process.exitCode = 0;
  }
}

let entry = null;
try { for (const dir of candidates()) { entry = entryIn(dir); if (entry) break; } } catch { entry = null; }
if (!entry) viaNpx();
else {
  process.argv = [process.argv[0], entry].concat(a);
  import(require("url").pathToFileURL(entry).href).catch((x) => {
    // Once the CLI has read stdin a second run would see none: report instead.
    if (process.stdin.readableDidRead) {
      const m = "hunch hook: Hunch failed to load (" + (x && x.message ? x.message : String(x)) + "); this call ran without Hunch checks.";
      process.stderr.write(m + "\\n");
      process.stdout.write(JSON.stringify({ systemMessage: m }) + "\\n");
      process.exitCode = 0;
      return;
    }
    viaNpx();
  });
}
`;
}
function launcherPinOf(text) {
  if (!ownsLauncherText(text)) return null;
  return declaredLauncherPin(text);
}
function writeHookLauncher(root, version = HUNCH_VERSION) {
  const file = join(root, HOOK_LAUNCHER_FILE);
  const next = renderHookLauncher(version);
  if (existsSync(file)) {
    if (lstatSync(file).isSymbolicLink()) return { path: file, action: "kept" };
    let before;
    try {
      before = readFileSync(file, "utf8");
    } catch (e) {
      return { path: file, action: "kept", reason: e.message };
    }
    if (!ownsLauncherText(before)) return { path: file, action: "kept" };
    if (before.replace(/\r\n/g, "\n") === next) return { path: file, action: "unchanged" };
    writeFileAtomic(file, next);
    return { path: file, action: "updated" };
  }
  mkdirSync(dirname(file), { recursive: true });
  writeFileAtomic(file, next);
  return { path: file, action: "created" };
}
function launcherIsCurrent(text) {
  const pin = launcherPinOf(text);
  return pin !== null && text.replace(/\r\n/g, "\n") === renderHookLauncher(pin);
}
function claudeAgentHookCommand(root, inv, say, ignored = false) {
  if (!inv.installed) return `${inv.agentHookShell} hook`;
  const l = writeHookLauncher(root);
  if (removeLegacyHookLauncher(root)) say(`  \u2713 removed the old ${LEGACY_HOOK_LAUNCHER_FILE} (the launcher now lives in ${HOOK_LAUNCHER_FILE})`);
  if (l.action === "kept" && l.reason) say(`  \u26A0 kept ${HOOK_LAUNCHER_FILE} as is: it could not be read (${l.reason}), so hooks run the slower pinned npx fallback; fix or remove it and re-run init to restore the fast path`);
  else if (l.action === "kept" && launcherKeptButRun(root)) say(`  \u26A0 kept ${HOOK_LAUNCHER_FILE} as is: its ${HOOK_LAUNCHER_MARKER} marker is not on the header line, so Hunch will not refresh it, but the hook bootstrap still runs it on every hook; restore the header line (or delete the file) and re-run init, or remove every ${HOOK_LAUNCHER_MARKER} mention to make hooks use the pinned npx fallback`);
  else if (l.action === "kept") say(`  \u26A0 kept your existing ${HOOK_LAUNCHER_FILE} (no ${HOOK_LAUNCHER_MARKER} header line), so hooks run the slower pinned npx fallback; delete it and re-run init to restore the fast path`);
  else if (l.action !== "unchanged") say(ignored ? `  \u2713 ${l.action} ${HOOK_LAUNCHER_FILE}` : `  \u2713 ${l.action} ${HOOK_LAUNCHER_FILE}: commit it, or hooks in other clones and worktrees fall back to the slower npx path`);
  return CLAUDE_HOOK_LAUNCHER_COMMAND;
}
function launcherKeptButRun(root) {
  try {
    const file = join(root, HOOK_LAUNCHER_FILE);
    if (lstatSync(file).isSymbolicLink() || !lstatSync(file).isFile()) return false;
    const text = readFileSync(file, "utf8");
    return !ownsLauncherText(text) && bootstrapRunsLauncher(text);
  } catch {
    return false;
  }
}
function removeLegacyHookLauncher(root) {
  const file = join(root, LEGACY_HOOK_LAUNCHER_FILE);
  try {
    if (!existsSync(file) || lstatSync(file).isSymbolicLink() || lstatSync(dirname(file)).isSymbolicLink()) return false;
    if (!ownsLauncherText(readFileSync(file, "utf8"))) return false;
    rmSync(file, { force: true });
    return true;
  } catch {
    return false;
  }
}

// src/integrations/hookmatch.ts
function isHunchHookCommand(command, requireProvider) {
  if (!requireProvider) return isClaudeCodeHookCommand(command);
  const published = /@davesheffer\/hunch/.test(command);
  const launcher = published || /(?:dist|src)[\\/]+cli[\\/]+index\.(?:js|ts)(?=["\s]|$)/.test(command);
  const legacyTail = /\s"hook"(?:\s+"--provider"\s+"[a-z]+")?\s*$/.test(command);
  return launcher && (legacyTail || /\s"?hook"?\s+"?--provider"?\s+"?[a-z]+"?\s*$/.test(command));
}
var ABSOLUTE = String.raw`(?:\/|[A-Za-z]:[\\/]|\\\\)`;
var CLI_ENTRY = String.raw`[\\/](?:dist|src)[\\/]+cli[\\/]+index\.(?:js|ts)`;
var SOURCE_HOOK = new RegExp(
  String.raw`^\s*(?:"?npx(?:\.cmd)?"?\s+"?tsx"?|"[^"]+"|\S+)\s+(?:"${ABSOLUTE}[^"]*${CLI_ENTRY}"|${ABSOLUTE}\S*${CLI_ENTRY})\s+"?hook"?\s*$`
);
function isClaudeCodeHookCommand(command) {
  const published = /^\s*"?npx(?:\.cmd)?"?\s+/i.test(command) && /--package=(?:hunch-exact@npm:)?@davesheffer\/hunch(?:@[^"\s]+)?(?=["\s])/.test(command) && /\s"?hunch"?\s+"?hook"?\s*$/.test(command);
  return published || SOURCE_HOOK.test(command) || isLauncherHookCommand(command);
}
var HOOK_TOOL = "hunch_hook";
function isServerHook(hook) {
  const h = hook;
  return h?.type === "mcp_tool" && h.server === "hunch" && h.tool === HOOK_TOOL;
}

// src/integrations/health.ts
import { existsSync as existsSync3, readFileSync as readFileSync2, lstatSync as lstatSync2, rmSync as rmSync2 } from "node:fs";
import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { dirname as dirname2, join as join3, resolve as resolve2 } from "node:path";

// node_modules/smol-toml/dist/error.js
/*!
 * Copyright (c) Squirrel Chat et al., All rights reserved.
 * SPDX-License-Identifier: BSD-3-Clause
 *
 * Redistribution and use in source and binary forms, with or without
 * modification, are permitted provided that the following conditions are met:
 *
 * 1. Redistributions of source code must retain the above copyright notice, this
 *    list of conditions and the following disclaimer.
 * 2. Redistributions in binary form must reproduce the above copyright notice,
 *    this list of conditions and the following disclaimer in the
 *    documentation and/or other materials provided with the distribution.
 * 3. Neither the name of the copyright holder nor the names of its contributors
 *    may be used to endorse or promote products derived from this software without
 *    specific prior written permission.
 *
 * THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
 * ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
 * WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
 * DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
 * FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
 * DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
 * SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
 * CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
 * OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
 * OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
 */
function getLineColFromPtr(string, ptr) {
  let lines = string.slice(0, ptr).split(/\r?\n/);
  return [lines.length, lines.pop().length + 1];
}
function makeCodeBlock(string, line, column) {
  let lines = string.split(/\r?\n/);
  let codeblock = "";
  let numberLen = (Math.log10(line + 1) | 0) + 1;
  for (let i = line - 1; i <= line + 1; i++) {
    let l = lines[i - 1];
    if (!l)
      continue;
    codeblock += i.toString().padEnd(numberLen, " ");
    codeblock += ":  ";
    codeblock += l;
    codeblock += "\n";
    if (i === line) {
      codeblock += " ".repeat(numberLen + column + 2);
      codeblock += "^\n";
    }
  }
  return codeblock;
}
var TomlError = class _TomlError extends Error {
  line;
  column;
  codeblock;
  constructor(message, options) {
    const [line, column] = getLineColFromPtr(options.toml, options.ptr);
    const codeblock = makeCodeBlock(options.toml, line, column);
    super(`Invalid TOML document: ${message}

${codeblock}`, options);
    this.line = line;
    this.column = column;
    this.codeblock = codeblock;
  }
  /** @internal */
  static x(message, ctx, ptr) {
    throw new _TomlError(message, { toml: ctx.s, ptr: ptr ?? ctx.p });
  }
};

// node_modules/smol-toml/dist/primitive.js
/*!
 * Copyright (c) Squirrel Chat et al., All rights reserved.
 * SPDX-License-Identifier: BSD-3-Clause
 *
 * Redistribution and use in source and binary forms, with or without
 * modification, are permitted provided that the following conditions are met:
 *
 * 1. Redistributions of source code must retain the above copyright notice, this
 *    list of conditions and the following disclaimer.
 * 2. Redistributions in binary form must reproduce the above copyright notice,
 *    this list of conditions and the following disclaimer in the
 *    documentation and/or other materials provided with the distribution.
 * 3. Neither the name of the copyright holder nor the names of its contributors
 *    may be used to endorse or promote products derived from this software without
 *    specific prior written permission.
 *
 * THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
 * ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
 * WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
 * DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
 * FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
 * DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
 * SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
 * CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
 * OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
 * OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
 */
function parseString(ctx) {
  let startPtr = ctx.p;
  let c = ctx.s.charCodeAt(ctx.p++);
  let first = c;
  let isLiteral = c === 39;
  let isMultiline = c === ctx.s.charCodeAt(ctx.p) && c === ctx.s.charCodeAt(ctx.p + 1);
  if (isMultiline) {
    if ((c = ctx.s.charCodeAt(ctx.p += 2)) === 10)
      ctx.p++;
    else if (c === 13 && ctx.s.charCodeAt(ctx.p + 1) === 10)
      ctx.p += 2;
  }
  let parsed = "";
  let sliceStart = ctx.p;
  let state = 0;
  for (; ctx.p < ctx.s.length; ctx.p++) {
    c = ctx.s.charCodeAt(ctx.p);
    if (isMultiline && (c === 10 || c === 13 && ctx.s.charCodeAt(ctx.p + 1) === 10)) {
      state = state && 3;
    } else if (c < 32 && c !== 9 || c === 127) {
      TomlError.x("control characters are not allowed in strings", ctx);
    } else if ((!state || state === 3) && c === first && (!isMultiline || ctx.s.charCodeAt(ctx.p + 1) === first && ctx.s.charCodeAt(ctx.p + 2) === first)) {
      if (isMultiline) {
        if (ctx.s.charCodeAt(ctx.p + 3) === first)
          ctx.p++;
        if (ctx.s.charCodeAt(ctx.p + 3) === first)
          ctx.p++;
      }
      if (!state) {
        let s = ctx.s.slice(sliceStart, ctx.p);
        parsed = parsed ? parsed + s : s;
      }
      ctx.p += isMultiline ? 3 : 1;
      return parsed;
    } else if (!state) {
      if (!isLiteral && c === 92) {
        parsed += ctx.s.slice(sliceStart, sliceStart = ctx.p);
        state = 1;
      }
    } else if (state === 1) {
      if (c === 120 || c === 117 || c === 85) {
        let errPtr = ctx.p++ - 1;
        let value = 0;
        let len = c === 120 ? 2 : c === 117 ? 4 : 8;
        for (let j = 0; j < len; j++, ctx.p++) {
          let hex = ctx.s.charCodeAt(ctx.p);
          let digit = (
            /* 0-9 */
            hex >= 48 && hex <= 57 ? hex - 48 : (
              /* A-F */
              hex >= 65 && hex <= 70 ? hex - 65 + 10 : (
                /* a-f */
                hex >= 97 && hex <= 102 ? hex - 97 + 10 : -1
              )
            )
          );
          if (digit < 0)
            TomlError.x("invalid non-hex character in unicode escape", ctx);
          value = value << 4 | digit;
        }
        if (value < 0 || value > 1114111 || value >= 55296 && value <= 57343) {
          TomlError.x("invalid unicode escape", ctx, errPtr);
        }
        parsed += String.fromCodePoint(value);
        sliceStart = ctx.p--;
        state = 0;
      } else if (isMultiline && (c === 32 || c === 9)) {
        state = 2;
      } else {
        if (c === 98)
          parsed += "\b";
        else if (c === 116)
          parsed += "	";
        else if (c === 110)
          parsed += "\n";
        else if (c === 102)
          parsed += "\f";
        else if (c === 114)
          parsed += "\r";
        else if (c === 101)
          parsed += "\x1B";
        else if (c === 34)
          parsed += '"';
        else if (c === 92)
          parsed += "\\";
        else
          TomlError.x("unrecognised escape sequence", ctx);
        sliceStart = ctx.p + 1;
        state = 0;
      }
    } else if (c !== 32 && c !== 9) {
      if (state === 2)
        TomlError.x("invalid escape: only line-ending whitespace may be escaped", ctx, sliceStart);
      state = !isLiteral && c === 92 ? 1 : 0;
      sliceStart = ctx.p;
    }
  }
  TomlError.x("unfinished string", ctx, startPtr);
}

// node_modules/smol-toml/dist/date.js
/*!
 * Copyright (c) Squirrel Chat et al., All rights reserved.
 * SPDX-License-Identifier: BSD-3-Clause
 *
 * Redistribution and use in source and binary forms, with or without
 * modification, are permitted provided that the following conditions are met:
 *
 * 1. Redistributions of source code must retain the above copyright notice, this
 *    list of conditions and the following disclaimer.
 * 2. Redistributions in binary form must reproduce the above copyright notice,
 *    this list of conditions and the following disclaimer in the
 *    documentation and/or other materials provided with the distribution.
 * 3. Neither the name of the copyright holder nor the names of its contributors
 *    may be used to endorse or promote products derived from this software without
 *    specific prior written permission.
 *
 * THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
 * ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
 * WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
 * DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
 * FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
 * DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
 * SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
 * CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
 * OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
 * OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
 */
var DATE_TIME_RE = /^(\d{4}-\d{2}-\d{2})?[Tt ]?(?:(\d{2}):\d{2}(?::\d{2}(?:\.\d+)?)?)?(Z|z|[-+]\d{2}:\d{2})?$/i;
var TomlDate = class _TomlDate extends Date {
  #hasDate = false;
  #hasTime = false;
  #offset = null;
  constructor(date, fasttype, unsafeDelim) {
    let hasDate = true;
    let hasTime = true;
    let offset = "Z";
    let c;
    if (typeof date === "string") {
      if (fasttype)
        prep: {
          if (fasttype < 3) {
            if (+date.slice(11, 13) > 23) {
              date = "";
              break prep;
            }
            if (fasttype === 2) {
              offset = null;
              date += "Z";
            } else if ((c = date.charCodeAt(date.length - 1)) !== 90 && c !== 122) {
              offset = date.slice(date.length - 6);
            }
            if (unsafeDelim)
              date = date.slice(0, 10) + "T" + date.slice(11);
          } else if (fasttype === 4) {
            date = +date.slice(0, 2) > 23 ? "" : `0000-01-01T${date}Z`;
          }
          hasDate = fasttype !== 4;
          hasTime = fasttype !== 3;
        }
      else {
        let match = date.match(DATE_TIME_RE);
        if (match) {
          if (!match[1]) {
            hasDate = false;
            date = `0000-01-01T${date}`;
          }
          hasTime = !!match[2];
          hasTime && date[10] === " " && (date = date.replace(" ", "T"));
          if (match[2] && +match[2] > 23) {
            date = "";
          } else {
            offset = match[3] || null;
            if (!offset && hasTime)
              date += "Z";
          }
        } else {
          date = "";
        }
      }
    }
    super(date);
    if (!isNaN(this.getTime())) {
      this.#hasDate = hasDate;
      this.#hasTime = hasTime;
      this.#offset = offset;
    }
  }
  isDateTime() {
    return this.#hasDate && this.#hasTime;
  }
  isLocal() {
    return !this.#hasDate || !this.#hasTime || !this.#offset;
  }
  isDate() {
    return this.#hasDate && !this.#hasTime;
  }
  isTime() {
    return this.#hasTime && !this.#hasDate;
  }
  isValid() {
    return this.#hasDate || this.#hasTime;
  }
  toISOString() {
    let iso = super.toISOString();
    if (this.isDate())
      return iso.slice(0, 10);
    if (this.isTime())
      return iso.slice(11, 23);
    if (this.#offset === null)
      return iso.slice(0, -1);
    if (this.#offset === "Z" || this.#offset === "z")
      return iso;
    let offset = +this.#offset.slice(1, 3) * 60 + +this.#offset.slice(4, 6);
    offset = this.#offset[0] === "-" ? offset : -offset;
    let offsetDate = new Date(this.getTime() - offset * 6e4);
    return offsetDate.toISOString().slice(0, -1) + this.#offset;
  }
  static wrapAsOffsetDateTime(jsDate, offset = "Z") {
    let date = new _TomlDate(jsDate);
    date.#offset = offset;
    return date;
  }
  static wrapAsLocalDateTime(jsDate) {
    let date = new _TomlDate(jsDate);
    date.#offset = null;
    return date;
  }
  static wrapAsLocalDate(jsDate) {
    let date = new _TomlDate(jsDate);
    date.#hasTime = false;
    date.#offset = null;
    return date;
  }
  static wrapAsLocalTime(jsDate) {
    let date = new _TomlDate(jsDate);
    date.#hasDate = false;
    date.#offset = null;
    return date;
  }
};

// node_modules/smol-toml/dist/extract.js
/*!
 * Copyright (c) Squirrel Chat et al., All rights reserved.
 * SPDX-License-Identifier: BSD-3-Clause
 *
 * Redistribution and use in source and binary forms, with or without
 * modification, are permitted provided that the following conditions are met:
 *
 * 1. Redistributions of source code must retain the above copyright notice, this
 *    list of conditions and the following disclaimer.
 * 2. Redistributions in binary form must reproduce the above copyright notice,
 *    this list of conditions and the following disclaimer in the
 *    documentation and/or other materials provided with the distribution.
 * 3. Neither the name of the copyright holder nor the names of its contributors
 *    may be used to endorse or promote products derived from this software without
 *    specific prior written permission.
 *
 * THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
 * ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
 * WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
 * DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
 * FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
 * DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
 * SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
 * CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
 * OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
 * OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
 */
function isDigit(char, base = 10) {
  return base === 16 ? char > 47 && char < 58 || char > 64 && char < 71 || char > 96 && char < 103 : char > 47 && char < 48 + base;
}
function isEndOfValue(char, delim) {
  return char === 32 || char === 9 || char === 10 || char === 13 || // Structure end or next value delimiter
  delim && (char === delim || char === 44) || // Comment
  char === 35;
}
function extractValue(ctx, end) {
  let errPtr = ctx.p;
  let c = ctx.s.charCodeAt(ctx.p);
  if (c === 91 || c === 123) {
    ctx.d-- || TomlError.x("document contains excessively nested structures. aborting.", ctx);
    let value = c === 91 ? parseArray(ctx) : parseInlineTable(ctx);
    ctx.d++;
    return value;
  }
  if (c === 34 || c === 39) {
    return parseString(ctx);
  }
  if (c === 116) {
    if (ctx.s.charCodeAt(++ctx.p) !== 114 || ctx.s.charCodeAt(++ctx.p) !== 117 || ctx.s.charCodeAt(++ctx.p) !== 101)
      TomlError.x("invalid value", ctx, errPtr);
    return ctx.p++, true;
  }
  if (c === 102) {
    if (ctx.s.charCodeAt(++ctx.p) !== 97 || ctx.s.charCodeAt(++ctx.p) !== 108 || ctx.s.charCodeAt(++ctx.p) !== 115 || ctx.s.charCodeAt(++ctx.p) !== 101)
      TomlError.x("invalid value", ctx, errPtr);
    return ctx.p++, false;
  }
  if (c === 43 || c === 45) {
    return parseNumber(ctx, ctx.p, ctx.s.charCodeAt(++ctx.p), 44 - c, end);
  }
  if (ctx.s.charCodeAt(ctx.p + 4) === 45 && ctx.s.charCodeAt(ctx.p + 7) === 45) {
    return parseDate(ctx, c, end);
  }
  if (ctx.s.charCodeAt(ctx.p + 2) === 58) {
    return parseTime(ctx, c, end);
  }
  return parseNumber(ctx, ctx.p, c, 0, end);
}
function parseNumber(ctx, startPtr, startChr, sign, endChr) {
  let c = startChr;
  let state = 0;
  let hasUnderscores = false;
  if (c === 105) {
    if (ctx.s.charCodeAt(++ctx.p) !== 110 || ctx.s.charCodeAt(++ctx.p) !== 102)
      TomlError.x("invalid value", ctx, startPtr);
    return ctx.p++, (sign || 1) / 0;
  }
  if (c === 110) {
    if (ctx.s.charCodeAt(++ctx.p) !== 97 || ctx.s.charCodeAt(++ctx.p) !== 110)
      TomlError.x("invalid value", ctx, startPtr);
    return ctx.p++, NaN;
  }
  if (c === 48) {
    if (++ctx.p >= ctx.s.length || isEndOfValue(c = ctx.s.charCodeAt(ctx.p), endChr))
      return ctx.bi === true ? 0n : 0;
    if (!sign) {
      if (c === 120)
        return parseIntegerBaseN(ctx, startPtr, 16, endChr);
      else if (c === 98)
        return parseIntegerBaseN(ctx, startPtr, 2, endChr);
      else if (c === 111)
        return parseIntegerBaseN(ctx, startPtr, 8, endChr);
    }
    if (c === 46)
      state = 2;
    else if (c === 101 || c === 69)
      state = 4;
    else
      TomlError.x("illegal leading zero", ctx, startPtr);
  } else if (!isDigit(c))
    TomlError.x("invalid value", ctx, startPtr);
  while (++ctx.p < ctx.s.length && (c = ctx.s.charCodeAt(ctx.p), !isEndOfValue(c, endChr))) {
    if (!state)
      state = 1;
    if (c === 95) {
      if (!(state & 1))
        TomlError.x("illegal underscore", ctx);
      state += 11;
      hasUnderscores = true;
    } else if (state === 1 && c === 46)
      state = 2;
    else if ((state === 1 || state === 3) && (c === 101 || c === 69))
      state = 4;
    else if (state === 4 && (c === 43 || c === 45)) {
    } else if (!isDigit(c))
      TomlError.x(`illegal character in numeric literal`, ctx);
    else if (state > 9)
      state -= 11;
    else if (!(state & 1))
      state++;
  }
  if (!state) {
    let val = (startChr - 48) * (sign || 1);
    return ctx.bi === true ? BigInt(val) : val;
  }
  if (!(state & 1))
    TomlError.x("unfinished numeric value", ctx, startPtr);
  let str2 = ctx.s.slice(startPtr, ctx.p);
  if (hasUnderscores)
    str2 = str2.replaceAll("_", "");
  return state > 1 ? parseFloat(str2) : parseInteger(ctx, str2, 10, startPtr);
}
function parseIntegerBaseN(ctx, startPtr, base, endChr) {
  let c, underscore = 1;
  while (++ctx.p < ctx.s.length && (c = ctx.s.charCodeAt(ctx.p), !isEndOfValue(c, endChr))) {
    if (c === 95) {
      if (underscore & 1)
        TomlError.x("illegal underscore", ctx);
      underscore = 3;
    } else if (!isDigit(c, base))
      TomlError.x(`illegal character in numeric literal`, ctx);
    else if (underscore & 1)
      underscore--;
  }
  if (underscore & 1)
    TomlError.x("unfinished numeric value", ctx);
  let str2 = ctx.s.slice(startPtr + 2, ctx.p);
  if (underscore)
    str2 = str2.replaceAll("_", "");
  return parseInteger(ctx, str2, base, startPtr);
}
function parseInteger(ctx, str2, base, startPtr) {
  if (ctx.bi !== true)
    int: {
      let val = parseInt(str2, base);
      if (!Number.isSafeInteger(val)) {
        if (ctx.bi)
          break int;
        TomlError.x("integer value cannot be represented losslessly", ctx, startPtr);
      }
      return val;
    }
  return base === 10 ? BigInt(str2) : BigInt((base === 2 ? "0b" : base === 8 ? "0o" : "0x") + str2);
}
function parseDate(ctx, c, endChr) {
  let startPtr = ctx.p++, unsafeSeparator;
  if (!isDigit(c) || !isDigit(ctx.s.charCodeAt(ctx.p++)) || !isDigit(ctx.s.charCodeAt(ctx.p++)) || !isDigit(ctx.s.charCodeAt(ctx.p++))) {
    return parseNumber(ctx, ctx.p = startPtr, c, 0, endChr);
  }
  ctx.p += 5;
  if (!isDigit(ctx.s.charCodeAt(ctx.p++)))
    TomlError.x("invalid date-time: date part is malformed", ctx, startPtr);
  if (ctx.p >= ctx.s.length || ((c = ctx.s.charCodeAt(ctx.p)) !== 32 || (unsafeSeparator = true, !isDigit(ctx.s.charCodeAt(ctx.p + 1)))) && c !== 84 && c !== 116) {
    let t2 = ctx.s.slice(startPtr, ctx.p);
    return readDate(ctx, t2, 3, false, startPtr);
  }
  if (ctx.s.charCodeAt(ctx.p += 3) !== 58)
    TomlError.x("invalid date-time: time part is malformed", ctx, startPtr);
  if (ctx.s.charCodeAt(ctx.p += 3) === 58)
    ctx.p += 3;
  if (ctx.s.charCodeAt(ctx.p) === 46)
    while (isDigit(ctx.s.charCodeAt(++ctx.p)))
      ;
  if (c = ctx.s.charCodeAt(ctx.p)) {
    if (c === 90 || c === 122) {
      let t2 = ctx.s.slice(startPtr, ++ctx.p);
      return readDate(ctx, t2, 1, unsafeSeparator, startPtr, "[+00:00]");
    }
    if (c === 43 || c === 45) {
      let t2 = ctx.s.slice(startPtr, ctx.p += 6);
      return readDate(ctx, t2, 1, unsafeSeparator, startPtr, !ctx.ld && "[" + ctx.s.slice(ctx.p - 6, ctx.p) + "]");
    }
  }
  let t = ctx.s.slice(startPtr, ctx.p);
  return readDate(ctx, t, 2, unsafeSeparator, startPtr);
}
function parseTime(ctx, c, endChr) {
  let start = ctx.p;
  if (!isDigit(c) || !isDigit(ctx.s.charCodeAt(++ctx.p))) {
    return parseNumber(ctx, --ctx.p, c, 0, endChr);
  }
  if (ctx.s.charCodeAt(ctx.p += 4) === 58)
    ctx.p += 3;
  if (ctx.s.charCodeAt(ctx.p) === 46)
    while (isDigit(ctx.s.charCodeAt(++ctx.p)))
      ;
  let t = ctx.s.slice(start, ctx.p);
  return readDate(ctx, t, 4, false, start);
}
function readDate(ctx, str2, type, unsafeDelim, errPtr, temporalSuffix) {
  if (ctx.ld) {
    let date = new TomlDate(str2, type, unsafeDelim);
    if (!date.isValid())
      TomlError.x("invalid date", ctx, errPtr);
    return date;
  }
  try {
    if (temporalSuffix)
      str2 += temporalSuffix;
    switch (type) {
      case 1:
        return Temporal.ZonedDateTime.from(str2);
      case 2:
        return Temporal.PlainDateTime.from(str2);
      case 3:
        return Temporal.PlainDate.from(str2);
      case 4:
        return Temporal.PlainTime.from(str2);
    }
  } catch (e) {
    TomlError.x(e instanceof Error ? e.message : "" + e, ctx, errPtr);
  }
}

// node_modules/smol-toml/dist/util.js
/*!
 * Copyright (c) Squirrel Chat et al., All rights reserved.
 * SPDX-License-Identifier: BSD-3-Clause
 *
 * Redistribution and use in source and binary forms, with or without
 * modification, are permitted provided that the following conditions are met:
 *
 * 1. Redistributions of source code must retain the above copyright notice, this
 *    list of conditions and the following disclaimer.
 * 2. Redistributions in binary form must reproduce the above copyright notice,
 *    this list of conditions and the following disclaimer in the
 *    documentation and/or other materials provided with the distribution.
 * 3. Neither the name of the copyright holder nor the names of its contributors
 *    may be used to endorse or promote products derived from this software without
 *    specific prior written permission.
 *
 * THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
 * ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
 * WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
 * DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
 * FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
 * DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
 * SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
 * CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
 * OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
 * OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
 */
function skipComment(ctx) {
  for (; ctx.p < ctx.s.length; ctx.p++) {
    let c = ctx.s.charCodeAt(ctx.p);
    if (c === 10)
      break;
    if (c === 13 && ctx.s.charCodeAt(ctx.p + 1) === 10) {
      ctx.p++;
      break;
    }
    if (c < 32 && c !== 9 || c === 127) {
      TomlError.x("control characters are not allowed in comments", ctx);
    }
  }
}
function skipVoid(ctx, banNewLines, banComments) {
  let c;
  while (ctx.p < ctx.s.length) {
    while (ctx.p < ctx.s.length && ((c = ctx.s.charCodeAt(ctx.p)) === 32 || c === 9 || !banNewLines && (c === 10 || c === 13 && ctx.s.charCodeAt(ctx.p + 1) === 10)))
      ctx.p++;
    if (banComments || c !== 35)
      break;
    skipComment(ctx);
  }
}

// node_modules/smol-toml/dist/struct.js
/*!
 * Copyright (c) Squirrel Chat et al., All rights reserved.
 * SPDX-License-Identifier: BSD-3-Clause
 *
 * Redistribution and use in source and binary forms, with or without
 * modification, are permitted provided that the following conditions are met:
 *
 * 1. Redistributions of source code must retain the above copyright notice, this
 *    list of conditions and the following disclaimer.
 * 2. Redistributions in binary form must reproduce the above copyright notice,
 *    this list of conditions and the following disclaimer in the
 *    documentation and/or other materials provided with the distribution.
 * 3. Neither the name of the copyright holder nor the names of its contributors
 *    may be used to endorse or promote products derived from this software without
 *    specific prior written permission.
 *
 * THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
 * ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
 * WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
 * DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
 * FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
 * DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
 * SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
 * CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
 * OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
 * OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
 */
function parseKey(ctx, end = 61) {
  let startPtr;
  let state = 0;
  let parsed = [];
  let sliceStart;
  let c = ctx.s.charCodeAt(startPtr = ctx.p);
  do {
    if (c === end) {
      if (!state)
        TomlError.x("unexpected end of key", ctx);
      if (state === 1)
        parsed.push(ctx.s.slice(sliceStart, ctx.p));
      return ctx.p++, parsed;
    } else if (c === 46) {
      if (!state)
        TomlError.x("illegal empty bare key", ctx);
      if (state === 1)
        parsed.push(ctx.s.slice(sliceStart, ctx.p));
      state = 0;
    } else if (!state && (c === 34 || c === 39)) {
      if (c === ctx.s.charCodeAt(ctx.p + 1) && c === ctx.s.charCodeAt(ctx.p + 2))
        TomlError.x("illegal quoted key: multiline strings are not allowed", ctx);
      parsed.push(parseString(ctx));
      state = 2;
      ctx.p--;
    } else if (c === 32 || c === 9) {
      if (state === 1) {
        parsed.push(ctx.s.slice(sliceStart, ctx.p));
        state = 2;
      }
    } else if (state === 2 || c < 48 && c !== 45 || c > 57 && c < 65 || c > 90 && c < 97 && c !== 95 || c > 122) {
      TomlError.x("illegal character in key", ctx);
    } else if (!state) {
      state = 1;
      sliceStart = ctx.p;
    }
  } while (c = ctx.s.charCodeAt(++ctx.p));
  TomlError.x("incomplete key-value: cannot find end of key", ctx, startPtr);
}
function parseInlineTable(ctx) {
  let startPtr = ctx.p++;
  let res = /* @__PURE__ */ Object.create(null);
  let seen = /* @__PURE__ */ new Set();
  let c;
  while (ctx.p < ctx.s.length) {
    skipVoid(ctx);
    if ((c = ctx.s.charCodeAt(ctx.p)) === 125) {
      ctx.p++;
      return res;
    }
    let k;
    let t = res;
    let hasOwn = false;
    let errPtr = ctx.p;
    let key = parseKey(ctx);
    for (let i = 0; i < key.length; i++) {
      if (i)
        t = hasOwn ? t[k] : t[k] = /* @__PURE__ */ Object.create(null);
      k = key[i];
      if ((hasOwn = Object.hasOwn(t, k)) && (typeof t[k] !== "object" || seen.has(t[k]))) {
        TomlError.x("trying to redefine an already defined value", ctx, errPtr);
      }
      let unsafe = k === "__proto__";
      if (ctx.uk && (unsafe || k === "constructor")) {
        t = ctx.uk !== 1 && TomlError.x("document contains an unsafe property", ctx, errPtr);
        break;
      }
      if (!hasOwn && unsafe) {
        Object.defineProperty(t, k, { enumerable: true, configurable: true, writable: true });
      }
    }
    if (hasOwn) {
      TomlError.x("trying to redefine an already defined value", ctx, errPtr);
    }
    skipVoid(ctx, true, true);
    let value = extractValue(
      ctx,
      125
      /* } */
    );
    if (t && typeof (t[k] = value) === "object")
      seen.add(value);
    skipVoid(ctx);
    if ((c = ctx.s.charCodeAt(ctx.p++)) === 125) {
      return res;
    }
    if (c !== 44)
      TomlError.x("expected comma or end of structure", ctx, ctx.p - 1);
  }
  TomlError.x("unfinished table", ctx, startPtr);
}
function parseArray(ctx) {
  let startPtr = ctx.p++;
  let res = [];
  let c;
  while (ctx.p < ctx.s.length) {
    skipVoid(ctx);
    if ((c = ctx.s.charCodeAt(ctx.p)) === 93) {
      ctx.p++;
      return res;
    }
    res.push(extractValue(
      ctx,
      93
      /* ] */
    ));
    skipVoid(ctx);
    if ((c = ctx.s.charCodeAt(ctx.p++)) === 93) {
      return res;
    }
    if (c !== 44)
      TomlError.x("expected comma or end of structure", ctx, ctx.p - 1);
  }
  TomlError.x("unfinished array", ctx, startPtr);
}

// node_modules/smol-toml/dist/parse.js
/*!
 * Copyright (c) Squirrel Chat et al., All rights reserved.
 * SPDX-License-Identifier: BSD-3-Clause
 *
 * Redistribution and use in source and binary forms, with or without
 * modification, are permitted provided that the following conditions are met:
 *
 * 1. Redistributions of source code must retain the above copyright notice, this
 *    list of conditions and the following disclaimer.
 * 2. Redistributions in binary form must reproduce the above copyright notice,
 *    this list of conditions and the following disclaimer in the
 *    documentation and/or other materials provided with the distribution.
 * 3. Neither the name of the copyright holder nor the names of its contributors
 *    may be used to endorse or promote products derived from this software without
 *    specific prior written permission.
 *
 * THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
 * ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
 * WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
 * DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
 * FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
 * DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
 * SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
 * CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
 * OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
 * OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
 */
function peekTable(ctx, key, table, meta, type) {
  let t = table;
  let m = meta;
  let k;
  let hasOwn = false;
  let state;
  for (let i = 0; i < key.length; i++) {
    if (i) {
      t = hasOwn ? t[k] : t[k] = /* @__PURE__ */ Object.create(null);
      m = (state = m[k]).c;
      if (type === 0 && (state.t === 1 || state.t === 2)) {
        return null;
      }
      if (state.t === 2) {
        let l = t.length - 1;
        t = t[l];
        m = m[l].c;
      }
    }
    k = key[i];
    if ((hasOwn = Object.hasOwn(t, k)) && m[k]?.t === 0 && m[k]?.d) {
      return null;
    }
    if (!hasOwn) {
      let unsafe = k === "__proto__";
      if (ctx.uk && (unsafe || k === "constructor"))
        return false;
      if (unsafe) {
        Object.defineProperty(t, k, { enumerable: true, configurable: true, writable: true });
        Object.defineProperty(m, k, { enumerable: true, configurable: true, writable: true });
      }
      m[k] = {
        t: i < key.length - 1 && type === 2 ? 3 : type,
        d: false,
        i: 0,
        c: /* @__PURE__ */ Object.create(null)
      };
    }
  }
  state = m[k];
  if (state.t !== type && !(type === 1 && state.t === 3)) {
    return null;
  }
  if (type === 2) {
    if (!state.d) {
      state.d = true;
      t[k] = [];
    }
    t[k].push(t = /* @__PURE__ */ Object.create(null));
    state.c[state.i++] = state = { t: 1, d: false, i: 0, c: /* @__PURE__ */ Object.create(null) };
  }
  if (state.d) {
    return null;
  }
  state.d = true;
  if (type === 1) {
    t = hasOwn ? t[k] : t[k] = /* @__PURE__ */ Object.create(null);
  } else if (type === 0 && hasOwn) {
    return null;
  }
  return [k, t, state.c];
}
function validateTablePeek(ctx, peek, ptr) {
  if (peek === null || ctx.uk === 2)
    TomlError.x(peek === null ? "trying to redefine an already defined table or value" : "document contains an unsafe property", ctx, ptr);
}
function parse(toml, options = {}) {
  let ctx = {
    s: toml,
    p: 0,
    d: options.maxDepth ?? 1e3,
    bi: options.integersAsBigInt ?? false,
    ld: options.useLegacyDate ?? true,
    uk: options.unsafeKeyBehaviour === "throw" ? 2 : options.unsafeKeyBehaviour === "drop" ? 1 : 0
  };
  let res = /* @__PURE__ */ Object.create(null);
  let meta = /* @__PURE__ */ Object.create(null);
  let tmp;
  let skipping = false;
  let tbl = res;
  let m = meta;
  if (toml.charCodeAt(0) === 65279)
    ctx.p++;
  skipVoid(ctx);
  while (ctx.p < toml.length) {
    if (toml.charCodeAt(ctx.p) === 91) {
      let isTableArray = toml.charCodeAt(++ctx.p) === 91;
      tmp = ctx.p += +isTableArray;
      skipping = false;
      let k = parseKey(
        ctx,
        93
        /* ] */
      );
      if (isTableArray) {
        if (toml.charCodeAt(ctx.p) !== 93) {
          TomlError.x("expected end of table array declaration", ctx);
        }
        ctx.p++;
      }
      let p = peekTable(
        ctx,
        k,
        res,
        meta,
        isTableArray ? 2 : 1
        /* Type.EXPLICIT */
      );
      if (!p) {
        validateTablePeek(ctx, p, tmp);
        skipping = true;
      } else {
        m = p[2];
        tbl = p[1];
      }
    } else {
      tmp = ctx.p;
      let k = parseKey(ctx);
      let p = peekTable(
        ctx,
        k,
        tbl,
        m,
        0
        /* Type.DOTTED */
      );
      if (!p && !skipping)
        validateTablePeek(ctx, p, tmp);
      skipVoid(ctx, true, true);
      let v = extractValue(ctx, void 0);
      if (p && !skipping)
        p[1][p[0]] = v;
    }
    skipVoid(ctx, true);
    if (ctx.p < toml.length && (tmp = toml.charCodeAt(ctx.p)) !== 10 && (tmp !== 13 || toml.charCodeAt(ctx.p + 1) !== 10)) {
      TomlError.x("each key-value declaration must be followed by an end-of-line", ctx);
    }
    skipVoid(ctx);
  }
  return res;
}

// node_modules/smol-toml/dist/stringify.js
/*!
 * Copyright (c) Squirrel Chat et al., All rights reserved.
 * SPDX-License-Identifier: BSD-3-Clause
 *
 * Redistribution and use in source and binary forms, with or without
 * modification, are permitted provided that the following conditions are met:
 *
 * 1. Redistributions of source code must retain the above copyright notice, this
 *    list of conditions and the following disclaimer.
 * 2. Redistributions in binary form must reproduce the above copyright notice,
 *    this list of conditions and the following disclaimer in the
 *    documentation and/or other materials provided with the distribution.
 * 3. Neither the name of the copyright holder nor the names of its contributors
 *    may be used to endorse or promote products derived from this software without
 *    specific prior written permission.
 *
 * THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
 * ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
 * WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
 * DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
 * FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
 * DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
 * SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
 * CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
 * OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
 * OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
 */
var HAS_WELLFORMED = !!"".isWellFormed;

// node_modules/smol-toml/dist/index.js
/*!
 * Copyright (c) Squirrel Chat et al., All rights reserved.
 * SPDX-License-Identifier: BSD-3-Clause
 *
 * Redistribution and use in source and binary forms, with or without
 * modification, are permitted provided that the following conditions are met:
 *
 * 1. Redistributions of source code must retain the above copyright notice, this
 *    list of conditions and the following disclaimer.
 * 2. Redistributions in binary form must reproduce the above copyright notice,
 *    this list of conditions and the following disclaimer in the
 *    documentation and/or other materials provided with the distribution.
 * 3. Neither the name of the copyright holder nor the names of its contributors
 *    may be used to endorse or promote products derived from this software without
 *    specific prior written permission.
 *
 * THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
 * ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
 * WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
 * DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
 * FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
 * DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
 * SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
 * CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
 * OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
 * OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
 */

// src/core/hookObservations.ts
import { existsSync as existsSync2 } from "node:fs";
import { join as join2 } from "node:path";
function ensureTable(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS hook_observations (
    provider TEXT NOT NULL, event TEXT NOT NULL, at TEXT NOT NULL, version TEXT NOT NULL,
    outcome TEXT,
    PRIMARY KEY (provider, event)
  )`);
  const columns = db.prepare("PRAGMA table_info(hook_observations)").all();
  if (!columns.some((column) => column.name === "outcome")) db.exec("ALTER TABLE hook_observations ADD COLUMN outcome TEXT");
}
function recordHookObservation(root, provider, event, outcome) {
  try {
    withServedDatabase(root, (db) => {
      ensureTable(db);
      const evidence = outcome === "failure" || outcome === "success" ? outcome : null;
      const at = (/* @__PURE__ */ new Date()).toISOString();
      db.prepare(`INSERT INTO hook_observations (provider, event, at, version, outcome)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(provider, event) DO UPDATE SET
          at = CASE WHEN excluded.outcome = 'failure' OR hook_observations.outcome IS NULL OR hook_observations.outcome != 'failure' THEN excluded.at ELSE hook_observations.at END,
          version = CASE WHEN excluded.outcome = 'failure' OR hook_observations.outcome IS NULL OR hook_observations.outcome != 'failure' THEN excluded.version ELSE hook_observations.version END,
          outcome = CASE WHEN excluded.outcome = 'failure' OR hook_observations.outcome = 'failure' THEN 'failure' ELSE excluded.outcome END`).run(provider, event, at, HUNCH_VERSION, evidence);
    });
  } catch {
  }
}
function readHookObservations(root) {
  if (!existsSync2(join2(root, ".hunch-cache", "served.db"))) return [];
  return withServedDatabase(root, (db) => {
    ensureTable(db);
    return db.prepare("SELECT provider, event, at, version, outcome FROM hook_observations ORDER BY at DESC").all();
  });
}

// src/core/agenthook.ts
import { isAbsolute, resolve } from "node:path";
var HOOK_PROVIDERS = ["claude", "codex", "vscode", "windsurf", "antigravity", "cursor", "devin"];
function contextTiming(provider) {
  if (contextReach(provider, "PreToolUse") === "now") return "memory arrives with the prompt and before each edit";
  if (contextReach(provider, "PostToolUse") === "never") return "this host shows the assistant nothing a hook says: memory comes from the rules file and the Hunch tools; edits are still checked";
  const prompt = contextReach(provider, "UserPromptSubmit") === "now" ? "with the prompt" : "with the first tool result after a prompt";
  return `memory arrives ${prompt}, when a file is opened, and right after an edit (this host takes no text before one); refusals still stop the edit`;
}
var ALL_CONTEXT = ["SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse", "PostToolUseFailure", "SubagentStart"];
var HOSTS = {
  claude: { prompt: true, outcome: true, postTool: true, closing: true, now: ALL_CONTEXT },
  codex: { prompt: true, outcome: true, postTool: true, closing: true, now: ALL_CONTEXT },
  // Copilot drops what a prompt or pre-tool hook answers beside a refusal.
  vscode: { prompt: true, outcome: true, postTool: true, now: ["SessionStart", "SubagentStart", "PostToolUse", "PostToolUseFailure"] },
  cursor: { prompt: true, outcome: true, postTool: true, now: ["SessionStart", "PostToolUse", "PostToolUseFailure"] },
  devin: { prompt: true, outcome: true, postTool: true, now: ["SessionStart", "UserPromptSubmit", "PostToolUse"] },
  // PreInvocation (our UserPromptSubmit) runs before every model call, so what waits for it is on
  // time. Its older versions send no result, so gates on one stay advisory.
  antigravity: { prompt: true, outcome: false, postTool: true, now: ["SessionStart", "UserPromptSubmit"] },
  windsurf: { prompt: true, outcome: false, postTool: true, now: [] }
};
function deliversPromptEvent(provider) {
  return HOSTS[provider].prompt;
}
function deliversCommandOutcome(provider) {
  return HOSTS[provider].outcome;
}
function deliversClosingMessage(provider) {
  return !!HOSTS[provider].closing;
}
function deliversPostToolEvent(provider) {
  return HOSTS[provider].postTool;
}
function contextReach(provider, event) {
  const { now } = HOSTS[provider];
  return now.includes(event) ? "now" : now.length ? "later" : "never";
}
function obj(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : null;
}
function str(value) {
  return typeof value === "string" && value.trim() ? value : void 0;
}
function stringAt(input, ...keys) {
  for (const key of keys) {
    const value = str(input[key]);
    if (value) return value;
  }
  return void 0;
}
function hunchToolName(name, input) {
  if (!name) return void 0;
  const lower = name.toLowerCase();
  if (lower === "notebookedit") return "Edit";
  if (/multi.*(edit|replace)|edit.*files|multi_replace/.test(lower)) return "MultiEdit";
  if (/^(read|read_file|view|view_file|view_file_outline)$/.test(lower)) return "Read";
  if (/^(edit|edit_file|strreplace|str_replace_editor|insert_edit_into_file|replace_string_in_file|replace_file_content)$/.test(lower) || /replace.*(string|content)/.test(lower)) return "Edit";
  if (/^(write|create|create_file|write_to_file)$/.test(lower) || /write.*file/.test(lower)) return "Write";
  if (/(shell|bash|terminal|run_command|run.*command|powershell)|^exec$/.test(lower)) return "Bash";
  if (/skill/.test(lower)) return "Skill";
  if (input.file_path && (input.new_string || input.content || input.edits?.length)) return "Edit";
  return name;
}
function oldText(raw) {
  const old = raw.old_string ?? raw.oldString ?? raw.old_str ?? raw.TargetContent ?? raw.targetContent ?? raw.Target;
  return typeof old === "string" ? old : void 0;
}
function edits(value) {
  if (!Array.isArray(value)) return void 0;
  const normalized = value.map((item) => obj(item)).filter((item) => !!item).map((item) => {
    const old = oldText(item);
    return { new_string: stringAt(item, "new_string", "newString", "new_str", "ReplacementContent", "replacementContent"), ...typeof old === "string" ? { old_string: old } : {}, ...(item.replace_all ?? item.replaceAll) === true ? { replace_all: true } : {} };
  });
  return normalized.length ? normalized : void 0;
}
var PATCH_HEADER = /^\*\*\* (Update|Add|Delete) File: (.+?)\s*$/;
var PATCH_MOVE = /^\*\*\* Move to: (.+?)\s*$/;
function parseApplyPatch(patch) {
  const files = [];
  let current;
  for (const line of patch.split(/\r?\n/)) {
    const header = PATCH_HEADER.exec(line);
    if (header) {
      current = { path: header[2], action: header[1].toLowerCase(), added_lines: [] };
      files.push(current);
      continue;
    }
    if (!current) continue;
    const move = PATCH_MOVE.exec(line);
    if (move) {
      current.moved_to = move[1];
      continue;
    }
    if (line.startsWith("*** ")) continue;
    if (/^\+\+\+ (?:[ab]\/|\/dev\/null)/.test(line)) continue;
    if (line.startsWith("+")) current.added_lines.push(line.slice(1));
  }
  return files;
}
function applyPatchTo(patch, path, current) {
  const removed = [];
  const hunks = [];
  let mine = false, add = false;
  for (const line of patch.split(/\r?\n/)) {
    const header = PATCH_HEADER.exec(line);
    if (header) {
      mine = header[2] === path;
      if (mine) add = header[1] === "Add";
      continue;
    }
    if (!mine || line.startsWith("*** ")) continue;
    if (line.startsWith("@@") || !hunks.length) hunks.push({ was: [], now: [] });
    if (line.startsWith("@@")) continue;
    const hunk = hunks.at(-1), body = line.slice(1);
    if (!line.startsWith("+")) hunk.was.push(body);
    if (!line.startsWith("-")) hunk.now.push(body);
    else removed.push(body);
  }
  if (add) return { after: hunks.flatMap((h) => h.now).join("\n"), removed };
  const text = current.split(/\r?\n/);
  let from = 0;
  for (const { was, now } of hunks) {
    const fits = (at2, same) => was.every((l, i) => at2 + i < text.length && same(text[at2 + i], l));
    const find = (same) => {
      for (let at2 = from; at2 + was.length <= text.length; at2++) if (fits(at2, same)) return at2;
      return -1;
    };
    let at = was.length ? find((a, b) => a === b) : text.length;
    if (at < 0) at = find((a, b) => a.trim() === b.trim());
    if (at < 0) return { after: null, removed };
    text.splice(at, was.length, ...now);
    from = at + now.length;
  }
  return { after: text.join("\n"), removed };
}
function applyPatchInput(raw) {
  const patch = [raw.command, raw.input, raw.patch, raw.content].find((v) => typeof v === "string" && /\*\*\* Begin Patch/.test(v));
  if (!patch) return void 0;
  const files = parseApplyPatch(patch);
  return files.length ? { file_path: files[0].path, content: patch, patch_files: files } : void 0;
}
function replacementsInput(value) {
  if (!Array.isArray(value)) return void 0;
  const lines = (text, mark) => text ? text.replace(/\r?\n$/, "").split(/\r?\n/).map((l) => mark + l) : [];
  const sections = value.map(obj).flatMap((item) => {
    const path = item && stringAt(item, "filePath", "file_path", "path");
    return path ? [`*** Update File: ${path}`, "@@", ...lines(oldText(item), "-"), ...lines(stringAt(item, "newString", "new_string"), "+")] : [];
  });
  return sections.length ? applyPatchInput({ patch: ["*** Begin Patch", ...sections, "*** End Patch"].join("\n") }) : void 0;
}
function normalizeToolInput(value, allowPatch = false) {
  const raw = obj(value) ?? (allowPatch && typeof value === "string" ? { patch: value } : null);
  if (!raw) return void 0;
  const several = replacementsInput(raw.replacements);
  if (several) return several;
  const patched = allowPatch && !stringAt(raw, "file_path", "filePath", "path") ? applyPatchInput(raw) : void 0;
  if (patched) return patched;
  const replacementChunks = Array.isArray(raw.ReplacementChunks) ? raw.ReplacementChunks : raw.replacementChunks;
  const chunkEdits = Array.isArray(replacementChunks) ? replacementChunks.map((chunk) => obj(chunk)).filter((chunk) => !!chunk).map((chunk) => {
    const old = oldText(chunk);
    return { new_string: stringAt(chunk, "ReplacementContent", "replacementContent", "new_string", "newString"), ...old === void 0 ? {} : { old_string: old } };
  }) : void 0;
  const out = {
    file_path: stringAt(raw, "file_path", "filePath", "path", "uri", "TargetFile", "targetFile", "AbsolutePath", "absolutePath", "Path", "notebook_path"),
    new_string: stringAt(raw, "new_string", "newString", "new_str", "ReplacementContent", "replacementContent", "Replacement", "new_source"),
    ...typeof raw.notebook_path === "string" ? { cell: { id: stringAt(raw, "cell_id"), mode: stringAt(raw, "edit_mode") ?? "replace" } } : {},
    ...oldText(raw) === void 0 ? {} : { old_string: oldText(raw) },
    ...(raw.replace_all ?? raw.replaceAll) === true ? { replace_all: true } : {},
    content: stringAt(raw, "content", "contents", "file_text", "CodeContent", "codeContent", "Content"),
    edits: edits(raw.edits) ?? edits(raw.files) ?? chunkEdits,
    // Codex's shell tools carry argv arrays (["bash", "-lc", "…"]); policies read one string.
    command: stringAt(raw, "command", "commandLine", "CommandLine", "cmd") ?? (Array.isArray(raw.command) && raw.command.every((p) => typeof p === "string") ? raw.command.join(" ") : void 0),
    skill: stringAt(raw, "skill", "skillName", "name"),
    ...typeof raw.target === "string" ? { target: raw.target } : {}
  };
  return Object.values(out).some((v) => v !== void 0) ? out : void 0;
}
var MAX_TOOL_OUTPUT = 2e5;
function textBlocks(value) {
  if (!Array.isArray(value) || !value.length) return void 0;
  const texts = [];
  for (const item of value) {
    const b = obj(item);
    if (!b || b.type !== "text" || typeof b.text !== "string") return void 0;
    texts.push(b.text);
  }
  return texts.join("\n");
}
function toolOutput(value) {
  if (typeof value === "string") return value.slice(0, MAX_TOOL_OUTPUT);
  const blocks = textBlocks(value) ?? textBlocks(obj(value)?.content);
  if (blocks !== void 0) return blocks.slice(0, MAX_TOOL_OUTPUT);
  const raw = obj(value);
  if (raw) {
    const parts = ["stdout", "stderr", "output", "content", "error", "message"].map((key) => raw[key]).flatMap((item) => typeof item === "string" && item ? [item] : []);
    if (parts.length) return parts.join("\n").slice(0, MAX_TOOL_OUTPUT);
  }
  try {
    return JSON.stringify(value ?? "").slice(0, MAX_TOOL_OUTPUT);
  } catch {
    return "";
  }
}
function explicitToolOutcome(response) {
  const raw = obj(response);
  if (!raw) return "unknown";
  if (raw.success === false || raw.is_error === true || raw.isError === true || raw.error !== void 0 && raw.error !== null) return "failure";
  const status = raw.status;
  if (typeof status === "string") {
    if (/^(?:failure|failed|error|errored)$/i.test(status.trim())) return "failure";
  }
  if (typeof raw.backgroundTaskId === "string" || raw.interrupted === true) return "unknown";
  let explicitSuccess = raw.success === true || raw.is_error === false || raw.isError === false;
  for (const key of ["exit_code", "exitCode", "return_code", "returnCode"]) {
    const value = raw[key];
    const numeric = typeof value === "number" ? value : typeof value === "string" && /^-?\d+$/.test(value.trim()) ? Number(value) : void 0;
    if (numeric === void 0 || !Number.isFinite(numeric)) continue;
    if (numeric !== 0) return "failure";
    explicitSuccess = true;
  }
  if (typeof status === "string" && /^(?:success|succeeded|ok|completed)$/i.test(status.trim())) explicitSuccess = true;
  if (explicitSuccess) return "success";
  if (["stdout", "stderr", "output", "content"].some((key) => Object.prototype.hasOwnProperty.call(raw, key))) return "success";
  return "unknown";
}
function copilotOutcome(raw, shell) {
  const output = toolOutput(raw.text_result_for_llm);
  if (raw.result_type !== "success") return { status: raw.result_type === void 0 ? "unknown" : "failure", output };
  if (!shell) return { status: "success", output };
  const code = /\bexit(?:ed with)? (?:exit )?code:? (\d+)\W*$/i.exec(output)?.[1];
  return { status: code === void 0 ? "unknown" : code === "0" ? "success" : "failure", output };
}
function antigravityOutcome(input, shell) {
  const error = str(input.error), output = toolOutput(error ?? input.result ?? "");
  if (error) return { status: "failure", output };
  if (input.result === void 0) return { status: "unknown", output };
  if (!shell) return { status: "success", output };
  const code = /^Command exited with code (-?\d+)/.exec(output)?.[1];
  return code === void 0 ? { status: "unknown", output, running: true } : { status: code === "0" ? "success" : "failure", output };
}
function cursorToolOutput(value) {
  if (typeof value !== "string") return value;
  try {
    const parsed = JSON.parse(value);
    return obj(parsed) ?? value;
  } catch {
    return value;
  }
}
function normalizeToolOutcome(input, event, provider) {
  if (event !== "PostToolUse" && event !== "PostToolUseFailure") return void 0;
  const copilot = obj(input.tool_result);
  if (event === "PostToolUse" && copilot && "text_result_for_llm" in copilot) return copilotOutcome(copilot, /bash|shell|terminal/i.test(stringAt(input, "tool_name") ?? ""));
  const response = input.tool_response ?? input.toolResponse ?? input.tool_result ?? input.toolResult ?? (provider === "cursor" ? cursorToolOutput(input.tool_output) ?? input.output : void 0);
  return {
    // Claude Code splits successful and failed calls into separate lifecycle
    // events. Providers without that split may expose an explicit result flag.
    status: event === "PostToolUseFailure" ? "failure" : explicitToolOutcome(response),
    output: event === "PostToolUseFailure" ? toolOutput(input.error ?? (provider === "cursor" ? input.error_message : void 0) ?? response) : toolOutput(response),
    ...typeof obj(response)?.backgroundTaskId === "string" ? { running: true } : {}
  };
}
function menuEvent(input, event) {
  const given = obj(obj(input.tool_input)?.answers);
  const answers = event === "PostToolUse" ? obj(obj(input.tool_response)?.answers) : null;
  const questions = obj(input.tool_input)?.questions;
  const optionsOf = (question) => {
    const q = (Array.isArray(questions) ? questions : []).map(obj).find((x) => x?.question === question);
    return (Array.isArray(q?.options) ? q.options : []).flatMap((o) => {
      const label = obj(o)?.label;
      return typeof label === "string" ? [label] : [];
    });
  };
  return {
    prefilled: event === "PreToolUse" && !!given && Object.keys(given).length > 0,
    picks: Object.entries(answers ?? {}).flatMap(([question, answer]) => typeof answer === "string" ? [{ question, answer, options: optionsOf(question) }] : [])
  };
}
function eventName(value, provider) {
  if (typeof value !== "string") return void 0;
  const name = value.toLowerCase();
  const map = {
    pretooluse: "PreToolUse",
    posttooluse: "PostToolUse",
    posttoolusefailure: "PostToolUseFailure",
    userpromptsubmit: "UserPromptSubmit",
    sessionstart: "SessionStart",
    subagentstart: "SubagentStart",
    precompact: "PreCompact",
    stop: "Stop"
  };
  if (map[name]) return map[name];
  if (provider === "cursor") {
    if (name === "beforesubmitprompt") return "UserPromptSubmit";
    if (name === "beforetoolexecution" || name === "beforefileedit" || name === "beforeshellexecution") return "PreToolUse";
    if (name === "afterfileedit" || name === "aftershellexecution") return "PostToolUse";
  }
  if (provider === "windsurf") {
    if (name === "pre_user_prompt") return "UserPromptSubmit";
    const action = /^(pre|post)_(write_code|run_command|read_code|mcp_tool_use)$/.exec(name);
    if (action) return action[1] === "pre" ? "PreToolUse" : "PostToolUse";
  }
  if (provider === "antigravity" && name === "preinvocation") return "UserPromptSubmit";
  return void 0;
}
function resolveEventPaths(evt, root, exists) {
  const input = evt.tool_input;
  if (!input || !evt.cwd || !isAbsolute(evt.cwd) || resolve(evt.cwd) === resolve(root)) return;
  const cwd = evt.cwd;
  const fromCwd = (path) => !isAbsolute(path) && !/^(?:[A-Za-z]:|file:)/.test(path) && (exists(resolve(cwd, path)) || !exists(resolve(root, path)));
  for (const f of input.patch_files ?? []) {
    if (!fromCwd(f.path) || f.moved_to && !exists(resolve(cwd, f.path)) && !exists(resolve(cwd, f.moved_to)) && exists(resolve(root, f.moved_to))) continue;
    f.written = f.path;
    f.path = resolve(cwd, f.path);
    if (f.moved_to) f.moved_to = resolve(cwd, f.moved_to);
  }
  if (input.patch_files?.length) input.file_path = input.patch_files[0].path;
  else if (input.file_path && fromCwd(input.file_path)) input.file_path = resolve(cwd, input.file_path);
}
function hookProvider(value) {
  return typeof value === "string" && HOOK_PROVIDERS.includes(value.toLowerCase()) ? value.toLowerCase() : null;
}
function realHookProvider(configured, raw, env = process.env) {
  const input = obj(raw);
  if (configured !== "claude" || !input) return configured;
  if (typeof input.cursor_version === "string") return "cursor";
  if (input.timestamp !== void 0 && input.permission_mode === void 0 && input.prompt_id === void 0) return "vscode";
  return env.DEVIN_PROJECT_DIR ? "devin" : configured;
}
function normalizeWindsurfEvent(input) {
  const action = stringAt(input, "agent_action_name")?.toLowerCase();
  const legacy = typeof input.event === "string" ? input.event : typeof input.hook_event_name === "string" ? input.hook_event_name : void 0;
  const name = eventName(action, "windsurf") ? action : legacy?.toLowerCase();
  const event = eventName(name, "windsurf");
  if (!name || !event) return null;
  const info = obj(input.tool_info) ?? obj(input.toolInput) ?? obj(input.tool_input) ?? {};
  const kind = name.replace(/^(?:pre|post)_/, "");
  const base = {
    hook_event_name: event,
    session_id: stringAt(input, "trajectory_id", "session_id", "sessionId")
  };
  if (event === "UserPromptSubmit") {
    return { ...base, prompt: stringAt(info, "user_prompt", "prompt") ?? stringAt(input, "prompt", "user_prompt", "userPrompt") };
  }
  const toolOutcome = normalizeToolOutcome(input, event);
  const outcome = toolOutcome ? { tool_outcome: toolOutcome } : {};
  if (kind === "run_command") {
    const command = stringAt(info, "command_line", "command", "commandLine");
    const cwd = stringAt(info, "cwd");
    return { ...base, ...cwd ? { cwd } : {}, tool_name: "Bash", tool_input: command ? { command } : void 0, ...outcome };
  }
  if (kind === "read_code") return { ...base, tool_name: "Read", ...outcome };
  if (kind === "mcp_tool_use") {
    const server = stringAt(info, "mcp_server_name", "server_name", "server");
    const tool = stringAt(info, "mcp_tool_name", "tool_name", "tool");
    return { ...base, tool_name: server && tool ? `mcp__${server}__${tool}` : tool ?? "mcp", ...outcome };
  }
  const toolInput = normalizeToolInput(info);
  return { ...base, tool_name: kind === "write_code" ? "Edit" : hunchToolName(stringAt(input, "tool_name", "toolName"), toolInput ?? {}), tool_input: toolInput, ...outcome };
}
function normalizeAntigravityEvent(input) {
  const named = stringAt(input, "hookEventName");
  const event = named ? eventName(named, "antigravity") : input.toolCall ? "PreToolUse" : input.invocationNum !== void 0 ? "SessionStart" : input.executionNum !== void 0 ? "Stop" : void 0;
  if (!event) return null;
  const call = obj(input.toolCall);
  const toolInput = normalizeToolInput(call?.args);
  const tool = hunchToolName(stringAt(call ?? {}, "name"), toolInput ?? {});
  const cwd = stringAt(input, "cwd"), prompt = stringAt(input, "lastUserInput");
  const why = stringAt(input, "terminationReason");
  return {
    hook_event_name: event,
    session_id: stringAt(input, "conversationId"),
    ...cwd ? { cwd } : {},
    tool_name: tool,
    tool_input: toolInput,
    ...event === "PostToolUse" ? { tool_outcome: antigravityOutcome(input, tool === "Bash") } : {},
    ...event === "UserPromptSubmit" && prompt ? { prompt } : {},
    ...event === "SessionStart" && !named ? { no_prompts: true } : {},
    ...event === "Stop" && why && /CANCEL|ERROR/.test(why) ? { interrupted: true } : {}
  };
}
function normalizeHookEvent(raw, provider) {
  const input = obj(raw);
  if (!input) return null;
  if (provider === "antigravity") return normalizeAntigravityEvent(input);
  if (provider === "windsurf") return normalizeWindsurfEvent(input);
  const event = eventName(input.hook_event_name ?? input.hookEventName ?? input.event, provider);
  if (!event) return null;
  const cursorShell = provider === "cursor" && input.tool_name === void 0 && input.tool_input === void 0 && typeof input.command === "string";
  const rawToolName = cursorShell ? "Shell" : stringAt(input, "tool_name", "toolName");
  const toolInput = normalizeToolInput(
    cursorShell ? { command: input.command } : input.tool_input ?? input.toolInput,
    // Copilot reports its apply_patch as Edit, still with the patch as input.
    /^(?:apply_patch|patch)$/i.test(rawToolName ?? "") ? provider !== "claude" : provider === "vscode" && rawToolName === "Edit"
  );
  const toolName = hunchToolName(rawToolName, toolInput ?? {});
  if (toolInput?.file_path && toolInput.command && toolName !== "Bash") delete toolInput.command;
  const toolOutcome = normalizeToolOutcome(input, event, provider);
  const ids = {
    prompt_id: input.prompt_id ?? (provider === "codex" ? input.turn_id : provider === "cursor" ? input.generation_id : void 0),
    cwd: input.cwd ?? (provider === "cursor" && Array.isArray(input.workspace_roots) && typeof input.workspace_roots[0] === "string" ? input.workspace_roots[0].replace(/^\/(?=[A-Za-z]:)/, "") : void 0),
    agent_id: input.agent_id,
    tool_use_id: input.tool_use_id
  };
  return {
    hook_event_name: event,
    session_id: stringAt(input, "session_id", "sessionId", "conversation_id", "conversationId"),
    // Codex says `turn_id` and Cursor `generation_id` where Claude Code says `prompt_id`; all are
    // the host's own per-prompt identities, never synthesized.
    ...Object.fromEntries(Object.entries(ids).filter(([, v]) => v !== void 0 && v !== null).map(([key, v]) => [key, typeof v === "string" ? v : ""])),
    tool_name: toolName,
    tool_input: toolInput,
    ...toolOutcome ? { tool_outcome: toolOutcome } : {},
    ...provider === "claude" && rawToolName === "AskUserQuestion" ? { menu: menuEvent(input, event) } : {},
    prompt: stringAt(input, "prompt", "user_prompt", "userPrompt"),
    source: stringAt(input, "source"),
    agent_type: stringAt(input, "agent_type", "agentType", "subagent_type", "subagentType"),
    ...event === "Stop" && (input.status === "aborted" || input.status === "error") ? { interrupted: true } : {},
    ...provider === "claude" && typeof input.transcript_path === "string" ? { transcript_path: input.transcript_path } : {},
    ...deliversClosingMessage(provider) && typeof input.last_assistant_message === "string" ? { last_assistant_message: input.last_assistant_message } : {}
  };
}
var MAX_CONTEXT_BYTES = 9900;
var CUT_NOTE = "\n\u2026cut here; hunch_context(<file or task>) has the rest.";
function fitContext(text, max = MAX_CONTEXT_BYTES) {
  if (Buffer.byteLength(text) <= max) return text;
  const head = Buffer.from(text).subarray(0, max - Buffer.byteLength(CUT_NOTE)).toString("utf8").replace(/\uFFFD+$/, "");
  const line = head.lastIndexOf("\n");
  return (line > head.length / 2 ? head.slice(0, line) : head) + CUT_NOTE;
}
function contextHookOutput(provider, event, full) {
  if (contextReach(provider, event) !== "now") return null;
  const text = fitContext(full);
  if (provider === "antigravity") return { injectSteps: [{ systemMessage: { systemMessage: text } }] };
  if (provider === "cursor") return { additional_context: text };
  const nested = { hookSpecificOutput: { hookEventName: event, additionalContext: text } };
  return provider === "vscode" ? { additionalContext: text, ...nested } : nested;
}
function denyHookOutput(provider, reason) {
  if (provider === "windsurf") return { output: null, exitCode: 2, stderr: reason };
  if (provider === "antigravity") return { output: { decision: "deny", reason } };
  if (provider === "cursor") return { output: { permission: "deny", user_message: reason, agent_message: reason } };
  if (provider === "devin") return { output: { decision: "block", reason } };
  const deny = { permissionDecision: "deny", permissionDecisionReason: reason };
  return { output: { ...provider === "vscode" ? deny : {}, hookSpecificOutput: { hookEventName: "PreToolUse", ...deny } } };
}
function postToolBlockOutput(provider, event, reason, context = "") {
  if (provider === "claude") {
    const text = event === "PostToolUseFailure" ? [reason, context].filter(Boolean).join("\n\n") : context;
    return text ? { decision: "block", reason, hookSpecificOutput: { hookEventName: event, additionalContext: text } } : { decision: "block", reason };
  }
  return contextHookOutput(provider, event, [reason, context].filter(Boolean).join("\n\n"));
}
function deliversPostToolBlock(provider) {
  return contextReach(provider, "PostToolUse") !== "never";
}
function stopHookOutput(provider, reason) {
  if (provider === "vscode") return { decision: "block", reason, hookSpecificOutput: { hookEventName: "Stop", decision: "block", reason } };
  if (provider === "cursor") return { followup_message: reason };
  if (provider === "antigravity") return { decision: "continue", reason };
  return { decision: "block", reason };
}

// src/integrations/health.ts
var CAPABILITY_EVIDENCE = {
  context: ["SessionStart", "UserPromptSubmit"],
  "edit-blocking": ["PreToolUse"],
  // A successful PostToolUse only proves that the post hook ran. A provider
  // may instead include an explicit failure status in that same event.
  "failure-capture": ["PostToolUseFailure", "PostToolUse"],
  compaction: ["PreCompact"]
};
var OBSERVATION_FRESH_MS = 30 * 864e5;
var CAPABILITIES = ["mcp", "context", "edit-blocking", "failure-capture", "compaction"];
var HARNESSES = {
  claude: { mcp: ".mcp.json", hooks: ".claude/settings.json", key: "mcpServers", events: ["SessionStart", "PreToolUse", "PostToolUseFailure", "PreCompact"] },
  codex: { mcp: ".codex/config.toml", hooks: ".codex/hooks.json", key: "hooks", events: ["SessionStart", "PreToolUse", "PostToolUse", "PreCompact"] },
  cursor: { mcp: ".cursor/mcp.json", hooks: ".cursor/hooks.json", key: "mcpServers", events: ["sessionStart", "preToolUse", "postToolUse", "preCompact"] },
  vscode: { mcp: ".vscode/mcp.json", hooks: ".github/hooks/hunch.json", key: "servers", events: ["SessionStart", "PreToolUse", "PostToolUse", "PreCompact"] },
  windsurf: { mcp: ".windsurf/mcp_config.json", hooks: ".windsurf/hooks.json", key: "mcpServers", events: ["", "pre_write_code", "post_run_command", ""] },
  antigravity: { mcp: ".agents/mcp_config.json", hooks: ".agents/hooks.json", key: "mcpServers", events: ["PreInvocation", "PreToolUse", "PostToolUse", ""] }
};
var SINCE_2_2 = /* @__PURE__ */ new Set(["cursor:preCompact", "vscode:PreCompact", "antigravity:PostToolUse"]);
var DEVIN_HOOKS = ".devin/hooks.json";
var DEVIN_V1_HOOKS = ".devin/hooks.v1.json";
function hasOwnHooks(root, host) {
  const file = host === "devin" ? DEVIN_V1_HOOKS : HARNESSES[host].hooks;
  try {
    const text = readFileSync2(join3(root, file), "utf8");
    if (new RegExp(`--provider\\W+${host}\\b`).test(text)) return true;
    return host === "claude" && commandsIn(parseJsonc(text)).some((c) => isHunchHookCommand(c, false));
  } catch {
    return false;
  }
}
function commandsIn(node) {
  if (!node || typeof node !== "object") return [];
  return Object.entries(node).flatMap(([k, v]) => k === "command" && typeof v === "string" ? [v] : commandsIn(v));
}
function hasAnyHooks(root) {
  return [...Object.keys(HARNESSES), "devin"].some((host) => hasOwnHooks(root, host));
}
function activeHooksFile(root, harness) {
  const legacy = HARNESSES[harness].hooks;
  if (harness !== "windsurf" || !existsSync3(join3(root, DEVIN_HOOKS))) return legacy;
  try {
    const hooks = parseJsonc(readFileSync2(join3(root, DEVIN_HOOKS), "utf8"))?.hooks;
    if (hooks && typeof hooks === "object" && Object.values(hooks).some((v) => Array.isArray(v) && v.length > 0)) return DEVIN_HOOKS;
    return legacy;
  } catch {
    return DEVIN_HOOKS;
  }
}
var exactVersion = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
var pinPattern = /@davesheffer\/hunch@([^\s"'\],;]+)/g;
var object = (v) => {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("expected a configuration object");
  return v;
};
function evidenceFor(capability, harness, observed, expectedVersion2) {
  const matches = observed.filter((o) => o.provider === harness && (capability !== "failure-capture" ? CAPABILITY_EVIDENCE[capability].includes(o.event) : o.event === "PostToolUseFailure" || o.event === "PostToolUse" && o.outcome === "failure"));
  return matches.find((o) => o.version === expectedVersion2 && Date.now() - Date.parse(o.at) <= OBSERVATION_FRESH_MS) ?? matches[0];
}
function strings(value) {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(strings);
  if (value && typeof value === "object") return Object.values(value).flatMap(strings);
  return [];
}
function hookCommands(value, includeDisabled = false) {
  if (Array.isArray(value)) return value.flatMap((v) => hookCommands(v, includeDisabled));
  if (!value || typeof value !== "object") return [];
  const obj2 = value;
  if (!includeDisabled && obj2.enabled === false || obj2.type !== void 0 && obj2.type !== "command") return [];
  const command = typeof obj2.command === "string" ? obj2.command : "";
  const own = publishedHookCommand(command) !== void 0 || isLauncherHookCommand(command) || /(?:dist|src)[\\/]+cli[\\/]+index\.(?:js|ts)/.test(command) && /\s"?hook"?(?:\s+"?--provider"?\s+"?[a-z]+"?)?\s*$/.test(command);
  return [...own ? [command] : [], ...obj2.hooks ? hookCommands(obj2.hooks, includeDisabled) : []];
}
var asksServer = (entries) => Array.isArray(entries) && entries.some((e) => Array.isArray(e?.hooks) && e.hooks.some(isServerHook));
function shellVariants(value) {
  return (Array.isArray(value) ? value : []).flatMap((entry) => {
    const { command, bash, powershell } = entry ?? {};
    if (typeof command !== "string" || !hookCommands(entry, true).length) return [];
    return [bash, powershell].filter((v) => typeof v === "string" && v.startsWith(command));
  });
}
function publishedHookCommand(command) {
  const parts = command.trim().match(/"[^"\\]*"|'[^']*'|[^\s"'\\]+/g);
  if (!parts || parts.join(" ") !== command.trim().replace(/\s+/g, " ")) return void 0;
  const tokens = parts.map((p) => /^["']/.test(p) ? p.slice(1, -1) : p);
  if (tokens.some((token) => /\s/.test(token))) return void 0;
  const bare = tokens.join(" ");
  return /^npx(?:\.cmd)? (?:-y|--yes) --package=(?:hunch-exact@npm:)?@davesheffer\/hunch@[0-9A-Za-z.+-]+ (?:-- )?hunch (?:mcp )?hook(?: --provider [a-z]+)?$/.test(bare) ? bare : void 0;
}
function misroutedHook(command) {
  return publishedHookCommand(command)?.includes(" hunch mcp hook") ?? false;
}
function codexBlock(raw) {
  const start = "# >>> hunch mcp (managed) >>>";
  const end = "# <<< hunch mcp <<<";
  if (raw.split(start).length !== 2 || raw.split(end).length !== 2) throw new Error("managed Hunch TOML block missing or duplicated; run hunch init after reviewing custom configuration");
  const begin = raw.indexOf(start), finish = raw.indexOf(end);
  if (finish < begin) throw new Error("malformed managed Hunch TOML block");
  const block = raw.slice(begin + start.length, finish);
  if ((raw.match(/^\s*\[mcp_servers\.hunch\]/gm) ?? []).length !== 1) throw new Error("missing or duplicate Hunch MCP table");
  if (!/^\s*\[mcp_servers\.hunch\]\s*$/m.test(block)) throw new Error("Hunch table is outside its managed block");
  return block;
}
function readLauncher(root, harness) {
  const spec = HARNESSES[harness];
  const raw = readFileSync2(join3(root, spec.mcp), "utf8");
  let config;
  if (harness === "codex") {
    config = object(object(parse(raw).mcp_servers).hunch);
  } else {
    config = object(object(object(parseJsonc(raw))[spec.key]).hunch);
  }
  if (config.enabled === false || config.disabled === true) throw new Error("Hunch MCP server is disabled");
  if (typeof config.command !== "string" || !config.command.trim() || !Array.isArray(config.args) || !config.args.every((a) => typeof a === "string")) throw new Error("expected a local stdio command and string arguments");
  return { command: config.command, args: config.args, customEnvironment: ["env", "env_vars", "cwd"].some((key) => config[key] !== void 0) };
}
function expectedVersion(root) {
  const file = join3(root, "package.json");
  if (!existsSync3(file)) return HUNCH_VERSION;
  const manifest = object(JSON.parse(withoutBom(readFileSync2(file, "utf8"))));
  const declarations = [manifest.dependencies, manifest.devDependencies, manifest.optionalDependencies].filter(Boolean).map(object).map((deps) => deps["@davesheffer/hunch"]).filter((v) => v !== void 0);
  if (new Set(declarations).size > 1) throw new Error("conflicting Hunch dependency versions");
  const version = declarations[0] ?? (manifest.name === "@davesheffer/hunch" ? manifest.version : HUNCH_VERSION);
  if (typeof version !== "string" || !exactVersion.test(version)) throw new Error("pin @davesheffer/hunch to an exact version in package.json before checking integrations");
  return version;
}
function inspectIntegrations(root, selected) {
  const report = { schema: "hunch.integration-health/1", expectedVersion: HUNCH_VERSION, scope: "repository-config", issues: [], notes: [], harnesses: [], pins: [] };
  try {
    report.expectedVersion = expectedVersion(root);
  } catch (e) {
    report.issues.push({ file: "package.json", code: "dependency-version", detail: e.message });
  }
  const firmness = readConfig(hunchPaths(root)).firmness;
  const recordPins = (file, values) => {
    for (const value of values) {
      const pins = [...value.matchAll(pinPattern)];
      if (value.includes("@davesheffer/hunch") && !pins.length) report.issues.push({ file, code: "unpinned-package", detail: "Hunch npm launcher has no exact version; run hunch init with the intended version" });
      for (const [, version = ""] of pins) {
        if (report.pins.some((p) => p.file === file && p.version === version)) continue;
        report.pins.push({ file, version });
        if (version !== report.expectedVersion) report.issues.push({ file, code: "version-drift", detail: `Hunch ${version} differs from expected ${report.expectedVersion}; run hunch integrations repair-pins` });
      }
    }
  };
  let launcherChecked = false;
  const checkLauncher = () => {
    if (launcherChecked) return;
    launcherChecked = true;
    const path = join3(root, HOOK_LAUNCHER_FILE);
    if (!existsSync3(path)) {
      report.notes.push(`${HOOK_LAUNCHER_FILE} is missing, so every hook runs the slower pinned npx fallback; run hunch update and commit it`);
      return;
    }
    let text = "";
    try {
      text = readFileSync2(path, "utf8");
    } catch (e) {
      report.notes.push(`${HOOK_LAUNCHER_FILE} is unreadable (${e.message}), so hooks run the slower pinned npx fallback`);
      return;
    }
    if (!ownsLauncherText(text) && bootstrapRunsLauncher(text)) {
      const declared = declaredLauncherPin(text);
      if (declared !== null) recordPins(HOOK_LAUNCHER_FILE, [`@davesheffer/hunch@${declared}`]);
      report.issues.push({ file: HOOK_LAUNCHER_FILE, code: "hook-launcher", detail: `mentions ${HOOK_LAUNCHER_MARKER} off its header line, so Hunch will not refresh it, but the hook bootstrap still runs it on every hook${declared !== null ? ` (it pins ${declared})` : ""}; restore the header line (or delete the file) and run hunch init, or remove every ${HOOK_LAUNCHER_MARKER} mention to use the pinned npx fallback` });
      return;
    }
    if (!ownsLauncherText(text)) {
      report.notes.push(`${HOOK_LAUNCHER_FILE} has no ${HOOK_LAUNCHER_MARKER} header line, so it is yours and hooks run the slower pinned npx fallback; delete it and run hunch init to restore the fast path`);
      return;
    }
    const first = report.issues.length;
    const pin = launcherPinOf(text);
    if (pin === null) {
      report.issues.push({ file: HOOK_LAUNCHER_FILE, code: "hook-launcher", detail: `carries the ${HOOK_LAUNCHER_MARKER} marker but no readable pin; run hunch integrations repair-pins to regenerate it` });
    } else {
      recordPins(HOOK_LAUNCHER_FILE, [`@davesheffer/hunch@${pin}`]);
      if (!launcherIsCurrent(text)) report.issues.push({ file: HOOK_LAUNCHER_FILE, code: "hook-launcher", detail: "modified, or written by an older Hunch template; run hunch integrations repair-pins to regenerate it" });
    }
    let linked = false;
    try {
      linked = lstatSync2(path).isSymbolicLink() || lstatSync2(dirname2(path)).isSymbolicLink();
    } catch {
      linked = false;
    }
    if (linked) for (const issue of report.issues.slice(first)) {
      issue.detail = issue.detail.replace(/; run hunch integrations repair-pins.*$/, `; it or its directory is a symlink, which repair-pins never writes through: re-create it as a regular file in a real directory (delete it, then run hunch init)`);
    }
  };
  let observed = [];
  try {
    observed = readHookObservations(root);
  } catch {
    observed = [];
  }
  for (const harness of selected ? [selected] : Object.keys(HARNESSES)) {
    const spec = HARNESSES[harness];
    const hooksFile = activeHooksFile(root, harness);
    if (!selected && !existsSync3(join3(root, spec.mcp)) && (!hooksFile || !existsSync3(join3(root, hooksFile)))) continue;
    const capabilities = Object.fromEntries(CAPABILITIES.map((c) => [c, { status: "untested", detail: "No runtime evidence" }]));
    report.harnesses.push({ harness, capabilities });
    const mcpPath = join3(root, spec.mcp);
    const hooksFileExists = Boolean(hooksFile && existsSync3(join3(root, hooksFile)));
    let mcpEntryAbsent = false;
    try {
      lstatSync2(mcpPath);
    } catch (e) {
      mcpEntryAbsent = e.code === "ENOENT";
    }
    try {
      const launcher = readLauncher(root, harness);
      recordPins(spec.mcp, [launcher.command, ...launcher.args]);
      capabilities.mcp.detail = `Configured locally; run \`hunch integrations check --probe --harness ${harness}\` to verify a fresh server, then reconnect the host`;
    } catch (e) {
      const notConfiguredHere = !selected && hooksFileExists && mcpEntryAbsent && e.code === "ENOENT";
      if (!notConfiguredHere) report.issues.push({ file: spec.mcp, code: "mcp-config", detail: e.message });
      capabilities.mcp.detail = notConfiguredHere ? "Not configured on this machine \u2014 a hooks file exists, but no local MCP config exists yet; run `hunch init` or set up this host" : "MCP configuration disabled, invalid, or outside supported inspection format";
    }
    let events = {};
    let disabled = false;
    const hooksAbsent = !!hooksFile && !existsSync3(join3(root, hooksFile));
    if (hooksFile && !hooksAbsent) {
      try {
        const config = object(parseJsonc(readFileSync2(join3(root, hooksFile), "utf8")));
        disabled = config.disableAllHooks === true;
        events = object(harness === "antigravity" ? config.hunch : config.hooks);
        const commands = Object.values(events).flatMap((v) => hookCommands(v));
        if (harness === "antigravity" && commands.length && !JSON.stringify(events.PreToolUse ?? "").includes("edit_file")) {
          report.notes.push(`${hooksFile} names tools Antigravity has renamed, so its edits pass unseen; run \`hunch init\` to update it`);
        }
        recordPins(hooksFile, commands);
        if (commands.some(isShape1LauncherHookCommand)) report.notes.push(`${hooksFile} hooks run the legacy launcher (${LEGACY_HOOK_LAUNCHER_FILE}); run \`hunch init\` to migrate`);
        else if (commands.some(isLegacyLauncherHookCommand)) report.notes.push(`${hooksFile} hooks use an older hook command; run \`hunch init\` to get the fail-open npx fallback`);
        if (commands.some((c) => isLauncherHookCommand(c) && !isShape1LauncherHookCommand(c))) checkLauncher();
        if (commands.some(misroutedHook)) report.issues.push({
          file: hooksFile,
          code: "hook-command",
          detail: "Hunch hooks invoke the MCP subcommand instead of the hook handler; run hunch integrations repair-pins"
        });
      } catch (e) {
        report.issues.push({ file: hooksFile, code: "hook-config", detail: e.message });
      }
    }
    for (const [i, capability] of ["context", "edit-blocking", "failure-capture", "compaction"].entries()) {
      const event = spec.events[i];
      const status = capabilities[capability];
      const matchesProvider = (command) => {
        if (misroutedHook(command)) return false;
        const dialect = (publishedHookCommand(command) ?? command).match(/"?--provider"?\s+"?([a-z]+)"?/i)?.[1]?.toLowerCase() ?? "claude";
        return dialect === harness;
      };
      if (!event) {
        status.status = capability === "context" ? "advisory-only" : "unsupported";
        status.detail = capability === "context" ? "Hunch relies on instructions and voluntary MCP calls on this adapter" : "No Hunch lifecycle adapter for this capability";
      } else if (hooksAbsent) {
        status.detail = `No ${hooksFile}; run hunch init to install this host's lifecycle hooks`;
      } else if (disabled || firmness === "off" || capability === "failure-capture" && process.env.HUNCH_PIPELINE === "0") {
        status.status = "unsupported";
        status.detail = "Disabled by local hook settings, firmness, or HUNCH_PIPELINE";
      } else if (!hookCommands(events[event]).some(matchesProvider) && !(harness === "claude" && asksServer(events[event]))) {
        if (hookCommands(events[event], true).some(matchesProvider)) {
          status.status = "unsupported";
          status.detail = `Hunch ${event} handler disabled by local hook settings`;
        } else {
          status.detail = `Missing Hunch ${event} handler`;
          if (SINCE_2_2.has(`${harness}:${event}`)) report.notes.push(`${hooksFile} lacks the ${event} hook this version adds; run \`hunch init\` to add it`);
          else report.issues.push({ file: hooksFile, code: "missing-hook", detail: status.detail });
        }
      } else if (capability === "edit-blocking" && firmness !== "strict") {
        status.status = "advisory-only";
        status.detail = `firmness=${firmness}; edits are not blocked`;
      } else {
        const hit = evidenceFor(capability, harness, observed, report.expectedVersion);
        const fresh = hit !== void 0 && Date.now() - Date.parse(hit.at) <= OBSERVATION_FRESH_MS;
        if (hit && fresh && hit.version === report.expectedVersion) {
          status.status = "verified";
          status.detail = `${hit.event} observed from the ${harness} host at ${hit.at} on Hunch ${hit.version}; matchers and tool coverage beyond that event are not verified`;
        } else if (hit) {
          status.detail = `${event} configured; last observed ${hit.at} on Hunch ${hit.version}${hit.version === report.expectedVersion ? " (stale)" : `, not the expected ${report.expectedVersion}`}`;
        } else if (capability === "failure-capture" && observed.some((o) => o.provider === harness && o.event === "PostToolUse")) {
          status.detail = `${event} configured; PostToolUse was observed, but no explicit failed-tool event was delivered, so failure capture remains untested`;
        } else {
          status.detail = `${event} configured; host delivery, matchers, and tool coverage are not verified`;
        }
      }
    }
  }
  for (const { harness, capabilities } of report.harnesses) {
    const said = harness === "windsurf" && hasOwnHooks(root, "devin") ? `Windsurf: ${contextTiming("windsurf")}. Devin: ${contextTiming("devin")}` : contextTiming(harness);
    capabilities.context.detail += `. How it arrives: ${said}`;
  }
  if (!report.harnesses.length) report.issues.push({ file: ".", code: "no-integrations", detail: "No repository integrations found; global and managed host settings are not inspected" });
  return report;
}
function hooksLeftBehind(root, home = homedir()) {
  const absent = ["claude", "codex", "cursor"].filter((name) => {
    const { mcp, hooks } = HARNESSES[name];
    const says = (file) => {
      try {
        return /hunch/i.test(readFileSync2(file, "utf8"));
      } catch {
        return false;
      }
    };
    return says(join3(root, mcp)) && !existsSync3(join3(root, hooks)) && ![join3(home, hooks), ...name === "claude" ? [join3(root, ".claude", "settings.local.json")] : []].some(says);
  }).map((name) => HARNESSES[name].hooks);
  return gitIgnored(root, absent);
}
function gitIgnored(root, files) {
  if (!files.length) return [];
  const r = spawnSync("git", ["check-ignore", "--", ...files], { cwd: root, encoding: "utf8", windowsHide: true });
  return r.status === 0 ? r.stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean) : [];
}
function launcherIsOurs(root) {
  const file = join3(root, HOOK_LAUNCHER_FILE);
  try {
    if (lstatSync2(dirname2(file)).isSymbolicLink()) return false;
    const entry = lstatSync2(file, { throwIfNoEntry: false });
    return !entry || entry.isFile() && ownsLauncherText(readFileSync2(file, "utf8"));
  } catch {
    return false;
  }
}
function listenToNotebooks(text) {
  const OLD = /^Edit\|Write\|MultiEdit(?=\||$)/;
  const entries = Object.values(object(object(parseJsonc(text)).hooks)).flatMap((v) => Array.isArray(v) ? v.map(object) : []);
  const ours = (e) => {
    const own = hookCommands([e]);
    return own.length > 0 && own.length === (Array.isArray(e.hooks) ? e.hooks.length : 0);
  };
  let out = text;
  for (const matcher of new Set(entries.filter(ours).map((e) => e.matcher))) {
    if (typeof matcher !== "string" || !OLD.test(matcher) || /\bNotebookEdit\b/.test(matcher)) continue;
    const quoted = JSON.stringify(matcher), n = entries.filter((e) => e.matcher === matcher).length;
    if (entries.some((e) => e.matcher === matcher && !ours(e)) || out.split(quoted).length - 1 !== n) continue;
    out = out.split(quoted).join(JSON.stringify(matcher.replace(OLD, "$&|NotebookEdit")));
  }
  return out;
}
function hooksToRenew(root) {
  return ["cursor", "vscode", "antigravity"].filter((name) => {
    const file = HARNESSES[name].hooks;
    if (!inspectIntegrations(root, name).notes.some((n) => n.startsWith(`${file} `) && / (?:names tools|lacks the) /.test(n))) return false;
    try {
      const config = object(parseJsonc(readFileSync2(join3(root, file), "utf8"))), events = object(name === "antigravity" ? config.hunch : config.hooks);
      const all = hookCommands(Object.values(events), true);
      return all.length > 0 && all.length === hookCommands(Object.values(events)).length;
    } catch {
      return false;
    }
  });
}
function newerHere(root) {
  try {
    return inspectIntegrations(root).pins.map((p) => p.version).filter((v) => isNewerVersion(v, HUNCH_VERSION)).sort((a, b) => isNewerVersion(a, b) ? -1 : 1)[0] ?? null;
  } catch {
    return null;
  }
}
var newerLine = (newer) => `this project uses Hunch ${newer}, newer than the ${HUNCH_VERSION} that runs here, so nothing was changed. Update yours first: npm i -g @davesheffer/hunch@${newer}`;
function assistantNeeds(root) {
  try {
    const broken = [...new Set(Object.values(HARNESSES).flatMap((spec) => [spec.mcp, spec.hooks]))].filter((file) => file?.endsWith(".json") && existsSync3(join3(root, file))).filter((file) => {
      const text = withoutBom(readFileSync2(join3(root, file), "utf8"));
      try {
        if (text.trim()) parseJsonc(text);
        return false;
      } catch {
        return true;
      }
    });
    const needs = broken.map((file) => `${file} has a typing error, so nothing in it works: correct it, then run hunch init`);
    const manifest = join3(root, "package.json");
    if (existsSync3(manifest) && object(JSON.parse(withoutBom(readFileSync2(manifest, "utf8")))).name === "@davesheffer/hunch") return needs;
    const report = inspectIntegrations(root), used = [.../* @__PURE__ */ new Set([...report.pins.map((p) => p.version), report.expectedVersion])], newer = newerHere(root);
    const behind = used.filter((v) => isNewerVersion(HUNCH_VERSION, v));
    if (newer) needs.push(`this project uses Hunch ${newer}, newer than the ${HUNCH_VERSION} that runs here: hunch update`);
    else if (behind.length) needs.push(`this project still uses Hunch ${behind.join(" and ")}, and this is ${HUNCH_VERSION}: hunch update`);
    return needs;
  } catch {
    return [];
  }
}
function repairIntegrationPins(root, opts = {}) {
  const version = expectedVersion(root);
  const pending = [];
  const read = (file) => existsSync3(join3(root, file)) ? readFileSync2(join3(root, file), "utf8") : null;
  const mayLaunch = !!opts.fastHooks && !opts.skip?.(HOOK_LAUNCHER_FILE) && launcherIsOurs(root);
  let runsLauncher = false;
  for (const [name, spec] of Object.entries(HARNESSES)) {
    for (const file of [spec.mcp, spec.hooks, ...name === "windsurf" ? [DEVIN_HOOKS, DEVIN_V1_HOOKS] : []].filter(Boolean)) {
      const path = join3(root, file);
      if (!existsSync3(path) || opts.skip?.(file)) continue;
      let current = resolve2(root);
      for (const part of file.split("/")) {
        current = join3(current, part);
        if (lstatSync2(current).isSymbolicLink()) throw new Error(`refusing to rewrite symlink: ${file}`);
      }
      const before = readFileSync2(path, "utf8");
      const replace = (text) => text.replace(pinPattern, (match, old) => {
        if (!exactVersion.test(old)) throw new Error(`refusing non-exact Hunch pin in ${file}`);
        return `@davesheffer/hunch@${version}`;
      }).replace(/--package=@davesheffer\/hunch@/g, "--package=hunch-exact@npm:@davesheffer/hunch@");
      let after;
      if (name === "codex" && file === spec.mcp) {
        readLauncher(root, "codex");
        const block = codexBlock(before);
        const table = object(object(parse(block).mcp_servers).hunch);
        if (Object.keys(table).some((key) => !["command", "args", "startup_timeout_sec"].includes(key))) throw new Error(`custom managed settings require manual pin repair: ${file}`);
        const lines = block.split("\n");
        if (lines.some((line) => line.trim() && !line.trim().startsWith("#") && !/^\s*(?:\[mcp_servers\.hunch\]|command\s*=|args\s*=|startup_timeout_sec\s*=)/.test(line))) throw new Error(`custom managed TOML requires manual pin repair: ${file}`);
        const next = lines.map((line) => /^\s*args\s*=/.test(line) ? replace(line.split("#")[0]) + (line.includes("#") ? `#${line.split("#").slice(1).join("#")}` : "") : line).join("\n");
        after = before.replace(block, next);
        parse(after);
      } else {
        const config = object(parseJsonc(before));
        const values = file === spec.mcp ? strings(object(object(config[spec.key]).hunch).args) : Object.values(object(name === "antigravity" ? config.hunch : file === DEVIN_V1_HOOKS ? config : config.hooks)).flatMap((v) => [...hookCommands(v, true), ...shellVariants(v)]);
        const enabledHooks = new Set(file === spec.hooks ? Object.values(object(name === "antigravity" ? config.hunch : config.hooks)).flatMap((v) => hookCommands(v)) : []);
        const replacements = new Map(values.map((v) => {
          const published = file === spec.hooks || file === DEVIN_HOOKS || file === DEVIN_V1_HOOKS ? publishedHookCommand(v) : void 0;
          let repaired = published?.replace(" hunch mcp hook", " hunch hook") ?? v;
          if (name === "claude" && file === spec.hooks && enabledHooks.has(v) && isLegacyLauncherHookCommand(v) && !isShape1LauncherHookCommand(v)) {
            const pin = v.match(/@davesheffer\/hunch@([0-9A-Za-z.+-]+)/)?.[1];
            if (pin && exactVersion.test(pin)) repaired = claudeHookLauncherCommand(pin);
          }
          if (mayLaunch && name === "claude" && file === spec.hooks && enabledHooks.has(v) && published?.endsWith(" hook")) {
            const pin = v.match(/@davesheffer\/hunch@([0-9A-Za-z.+-]+)/)?.[1];
            if (pin && exactVersion.test(pin)) repaired = claudeHookLauncherCommand(pin);
          }
          if (name === "claude" && file === spec.hooks && enabledHooks.has(v) && isLauncherHookCommand(repaired) && !isShape1LauncherHookCommand(repaired)) runsLauncher = true;
          return [v, replace(repaired)];
        }).filter(([a, b]) => a !== b));
        const counts = /* @__PURE__ */ new Map();
        after = before.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:[^"\\]|\\.)*"/g, (token) => {
          if (!token.startsWith('"')) return token;
          const value = JSON.parse(token);
          const replacement = replacements.get(value);
          if (replacement !== void 0) counts.set(value, (counts.get(value) ?? 0) + 1);
          return replacement !== void 0 && replacement !== value ? JSON.stringify(replacement) : token;
        });
        for (const [value, count] of counts) {
          if (count !== values.filter((v) => v === value).length) throw new Error(`ambiguous Hunch string also appears outside managed settings in ${file}; refusing repair`);
        }
      }
      if (name === "claude" && file === spec.hooks) after = listenToNotebooks(after);
      if (before !== after) pending.push({ file, before, after });
    }
  }
  const launcher = join3(root, HOOK_LAUNCHER_FILE);
  let launcherText = null;
  if (existsSync3(launcher) && !opts.skip?.(HOOK_LAUNCHER_FILE) && !opts.skip?.(HARNESSES.claude.hooks)) {
    try {
      if (lstatSync2(launcher).isFile() && !lstatSync2(dirname2(launcher)).isSymbolicLink()) launcherText = readFileSync2(launcher, "utf8");
    } catch {
      launcherText = null;
    }
  }
  if (launcherText !== null) {
    const before = launcherText;
    const pin = launcherPinOf(before);
    if (ownsLauncherText(before) && (pin !== version || !launcherIsCurrent(before))) {
      if (!exactVersion.test(version)) throw new Error(`refusing non-exact Hunch pin for ${HOOK_LAUNCHER_FILE}`);
      pending.push({ file: HOOK_LAUNCHER_FILE, before, after: renderHookLauncher(version) });
    }
  }
  if (mayLaunch && runsLauncher && !existsSync3(launcher)) {
    if (!exactVersion.test(version)) throw new Error(`refusing non-exact Hunch pin for ${HOOK_LAUNCHER_FILE}`);
    pending.unshift({ file: HOOK_LAUNCHER_FILE, before: null, after: renderHookLauncher(version) });
  }
  for (const { file, before } of pending) if (read(file) !== before) throw new Error(`${file} changed during repair; retry`);
  let done = 0;
  try {
    for (const { file, after } of pending) {
      writeFileAtomic(join3(root, file), after);
      done++;
    }
  } catch (error) {
    const failed = pending[done].file;
    const unrestored = [];
    const edited = [];
    for (const { file, before, after } of pending.slice(0, done).reverse()) {
      try {
        if (readFileSync2(join3(root, file), "utf8") !== after) {
          edited.push(file);
          continue;
        }
        if (before === null) rmSync2(join3(root, file));
        else writeFileAtomic(join3(root, file), before);
      } catch {
        unrestored.push(file);
      }
    }
    const notes = [
      ...unrestored.length ? [`could NOT restore ${unrestored.join(", ")}; check them by hand`] : [],
      ...edited.length ? [`left ${edited.join(", ")} as edited by someone else after repair wrote it; check them by hand`] : []
    ];
    const state = notes.length ? notes.join("; ") : done ? `restored ${done} already-updated file(s); nothing changed` : "nothing changed";
    throw new Error(`repair-pins could not write ${failed} (${error.message}); ${state}`, { cause: error });
  }
  return pending.map((p) => p.file);
}
function integrationHealthFails(report, required = []) {
  return report.issues.length > 0 || report.harnesses.some((h) => required.some((c) => h.capabilities[c].status !== "verified"));
}
function formatIntegrationHealth(report) {
  return [
    `Hunch integrations \u2014 expected ${report.expectedVersion} (repository configuration only)`,
    ...report.harnesses.map((h) => `${h.harness}:
${CAPABILITIES.map((c) => `  ${c}: ${h.capabilities[c].status} \u2014 ${h.capabilities[c].detail}`).join("\n")}`),
    ...report.issues.map((i) => `ERROR ${i.file}: ${i.detail}`),
    ...report.notes.map((n) => `NOTE ${n}`),
    "Hooks become verified only from lifecycle events observed inside the host on the expected version within 30 days. Global settings, active sessions, and model compliance are not verified."
  ].join("\n");
}
function integrationSessionWarning(root, harness) {
  if (process.env.HUNCH_BY_PLUGIN) return "";
  if (harness === "devin") return "";
  try {
    const report = inspectIntegrations(root, harness);
    if (!report.issues.length) return "";
    const issues = [...new Set(report.issues.map((i) => `${i.file}: ${i.detail}`))];
    return `Hunch integration needs attention: ${issues.slice(0, 3).join("; ").slice(0, 1200)}. Run hunch integrations check; do not assume full harness coverage.`;
  } catch {
    return "";
  }
}

export {
  LEGACY_HOOK_LAUNCHER_FILE,
  ownsLauncherText,
  claudeAgentHookCommand,
  isHunchHookCommand,
  HOOK_TOOL,
  isServerHook,
  parse,
  require_cross_spawn,
  recordHookObservation,
  deliversPromptEvent,
  deliversCommandOutcome,
  deliversClosingMessage,
  deliversPostToolEvent,
  contextReach,
  applyPatchTo,
  resolveEventPaths,
  hookProvider,
  realHookProvider,
  normalizeHookEvent,
  MAX_CONTEXT_BYTES,
  contextHookOutput,
  denyHookOutput,
  postToolBlockOutput,
  deliversPostToolBlock,
  stopHookOutput,
  CAPABILITIES,
  HARNESSES,
  hasOwnHooks,
  hasAnyHooks,
  readLauncher,
  expectedVersion,
  inspectIntegrations,
  hooksLeftBehind,
  gitIgnored,
  hooksToRenew,
  newerHere,
  newerLine,
  assistantNeeds,
  repairIntegrationPins,
  integrationHealthFails,
  formatIntegrationHealth,
  integrationSessionWarning
};
