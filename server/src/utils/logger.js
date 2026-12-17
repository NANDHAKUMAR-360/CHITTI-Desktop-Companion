const LEVELS = {
  error: 0,
  warn: 1,
  info: 2,
  debug: 3
};

function createLogger(level = 'info') {
  const threshold = LEVELS[level] !== undefined ? LEVELS[level] : LEVELS.info;

  function emit(lvl, message, meta = {}) {
    if (LEVELS[lvl] > threshold) return;
    const entry = {
      ts: new Date().toISOString(),
      level: lvl,
      msg: message,
      ...meta
    };
    const line = JSON.stringify(entry);
    if (lvl === 'error') {
      console.error(line);
    } else if (lvl === 'warn') {
      console.warn(line);
    } else {
      console.log(line);
    }
  }

  return {
    error: (msg, meta) => emit('error', msg, meta),
    warn: (msg, meta) => emit('warn', msg, meta),
    info: (msg, meta) => emit('info', msg, meta),
    debug: (msg, meta) => emit('debug', msg, meta)
  };
}

module.exports = { createLogger };
