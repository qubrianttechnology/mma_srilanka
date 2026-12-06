(() => {
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const snow = document.createElement('div');
  snow.className = 'seasonal-snow';
  snow.setAttribute('aria-hidden', 'true');

  const count = innerWidth < 640 ? 18 : 38;
  for (let i = 0; i < count; i++) {
    const flake = document.createElement('span');
    flake.style.setProperty('--snow-left', (i + Math.random()) / count * 100 + '%');
    flake.style.setProperty('--snow-size', (2 + Math.random() * 4) + 'px');
    flake.style.setProperty('--snow-drift', (Math.random() * 100 - 50) + 'px');
    flake.style.setProperty('--snow-speed', (9 + Math.random() * 8) + 's');
    flake.style.setProperty('--snow-delay', (-Math.random() * 17) + 's');
    snow.append(flake);
  }

  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'seasonal-snow-toggle';
  toggle.textContent = '\u2744';
  toggle.setAttribute('aria-label', 'Snowfall');
  let enabled = true;
  try { enabled = sessionStorage.getItem('slmmaf-snowfall') !== 'off'; } catch {}

  function syncSnow() {
    snow.hidden = !enabled || reduceMotion.matches || document.hidden;
    toggle.hidden = reduceMotion.matches;
    toggle.setAttribute('aria-pressed', String(enabled));
    toggle.title = enabled ? 'Pause snowfall' : 'Resume snowfall';
  }

  toggle.addEventListener('click', () => {
    enabled = !enabled;
    try { sessionStorage.setItem('slmmaf-snowfall', enabled ? 'on' : 'off'); } catch {}
    syncSnow();
  });
  reduceMotion.addEventListener('change', syncSnow);
  document.addEventListener('visibilitychange', syncSnow);
  syncSnow();
  document.body.append(snow, toggle);
})();
