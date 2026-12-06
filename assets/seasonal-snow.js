(() => {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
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

  snow.addEventListener('animationend', event => {
    if (event.target === snow) snow.remove();
  });
  document.body.append(snow);
})();
