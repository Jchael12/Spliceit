// fetch supports the same bearer authentication as the rest of the API.
export function watchGroups(token, refresh) {
  const controller = new AbortController();
  const { signal } = controller;
  let retry;
  async function connect() {
    try {
      const response = await fetch("/api/groups/live", {
        signal, headers: token === "cookie" ? {} : { Authorization: "Bearer " + token },
      });
      if (!response.ok) return;
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      while (!signal.aborted) {
        const { value, done } = await reader.read();
        if (done) break;
        const events = (buffer + value).split("\n\n");
        buffer = events.pop();
        if (events.includes("data: changed")) refresh();
      }
    } catch {
      // Polling remains active during network interruptions.
    } finally {
      if (!signal.aborted) retry = setTimeout(connect, 3000);
    }
  }
  connect();
  return () => {
    controller.abort();
    clearTimeout(retry);
  };
}
