export const entries = [];

function write(level, message, fields) {
  entries.push({ level, message, fields });
  if (process.env.LOG_STDOUT === "1") console.log(JSON.stringify({ level, message, ...fields }));
}

export const log = {
  info: (message, fields = {}) => write("info", message, fields),
  error: (message, fields = {}) => write("error", message, fields),
};
