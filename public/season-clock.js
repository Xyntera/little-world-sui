// Anchor the countdown to the API clock, including on devices with an incorrect wall clock.
export function seasonClock(element, refresh) {
  let timer;
  function stop() { clearInterval(timer); }
  return {
    stop,
    sync({ endsAt, now }) {
      stop();
      const remaining = endsAt - now;
      const started = performance.now();
      const date = new Date(endsAt).toLocaleDateString('en-US', {
        month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC'
      });
      function tick() {
        const seconds = Math.ceil((remaining - (performance.now() - started)) / 1000);
        if (seconds <= 0) {
          element.textContent = 'Season 1 has ended';
          stop();
          if (remaining > 0) refresh();
          return;
        }
        const time = seconds >= 86400 ? Math.floor(seconds / 86400) + 'd ' + Math.floor(seconds % 86400 / 3600) + 'h'
          : seconds >= 3600 ? Math.floor(seconds / 3600) + 'h ' + Math.floor(seconds % 3600 / 60) + 'm'
          : seconds >= 60 ? Math.floor(seconds / 60) + 'm' : seconds + 's';
        element.textContent = time + ' left · Ends ' + date + ' at 00:00 UTC';
      }
      timer = setInterval(tick, 1000);
      tick();
    }
  };
}
