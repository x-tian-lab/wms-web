// UTF-8 decoding is done by the caller in streaming mode. Retain incomplete frames.
export function createSseParser(onEvent, onError = null) {
  let pending = '';

  function dispatch(frame) {
    const data = frame
      .split(/\r?\n/)
      .filter(line => line.startsWith('data:'))
      .map(line => line.slice(5).trimStart())
      .join('\n');
    if (!data) return;
    let parsed;
    try {
      parsed = JSON.parse(data);
    } catch (err) {
      if (typeof onError === 'function') onError(err, data);
      return;
    }
    onEvent(parsed);
  }

  function parse(text = '', flush = false) {
    pending += text;
    let match;
    while ((match = /\r?\n\r?\n/.exec(pending))) {
      const frame = pending.slice(0, match.index);
      pending = pending.slice(match.index + match[0].length);
      dispatch(frame);
    }
    if (flush && pending.trim()) {
      const frame = pending;
      pending = '';
      dispatch(frame);
    }
  }

  parse.flush = () => parse('', true);
  return parse;
}
