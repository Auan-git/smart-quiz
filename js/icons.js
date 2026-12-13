// 本地图标集中定义，内联引用在双击打开时也可用。
(() => {
  const glyphs = {
    book: 'M12 6Q8 3 2 4v15q6-1 10 2 4-3 10-2V4Q16 3 12 6v15',
    folder: 'M3 6q0-2 2-2h5l2 3h7q2 0 2 2v9q0 2-2 2H5q-2 0-2-2ZM3 10h18',
    history:'M3 11a9 9 0 1 1 2 7M3 5v6h6m3-4v6l3 2',
    moon: 'M21 14A9 9 0 0 1 10 3a9.1 9.1 0 1 0 11 11Z',
    sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5',
    settings: 'm10 2-.6 2.4-2.2 1.3-2.4-.6-2.1 3.7 1.8 1.8v2.8l-1.8 1.8 2.1 3.7 2.4-.6 2.2 1.3L10 22h4l.6-2.4 2.2-1.3 2.4.6 2.1-3.7-1.8-1.8v-2.8l1.8-1.8-2.1-3.7-2.4.6-2.2-1.3L14 2ZM15.4 12a3.4 3.4 0 1 1-6.8 0 3.4 3.4 0 1 1 6.8 0',
    switch: 'M3 8h17l-4-4M21 16H4l4 4',
    plus:'M12 5v14M5 12h14',
    arrow:'M4 12h16m-6-6 6 6-6 6',
    next:'m9 6 6 6-6 6',
    random:'M3 6h2c6 0 8 12 13 12h3m-3-3 3 3-3 3M3 18h2q2 0 4-3m5-6q2-3 4-3h3m-3-3 3 3-3 3',
    exam:'M8 5H6q-2 0-2 2v13q0 2 2 2h12q2 0 2-2V7q0-2-2-2h-2M8 3h8v4H8zM8 12h8m-8 5h5',
    wrong:'M6 3h13v18H6a2 2 0 0 1-2-2V5q0-2 2-2ZM4 18q0-2 2-2h13M10 7l5 5m0-5-5 5',
    star:'m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.9-6.2-3.3-6.2 3.3L7 14.2 2 9.3l6.9-1Z',
    chart:'M4 20v-7m8 7V4m8 16V9',
    list:'M8 5h13M8 12h13M8 19h13M3 5h.1M3 12h.1M3 19h.1',
    search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6',
    listen:'M3 16v-4a9 9 0 0 1 18 0v4m-18-3h4v7H5q-2 0-2-2zm18 0h-4v7h2q2 0 2-2z',
    cloud:'M8 18H6a4.5 4.5 0 1 1 0-9 6.7 6.7 0 0 1 13 1 4 4 0 0 1-1 8h-2m-4 3V11m-3 3 3-3 3 3',
    edit:'m15 5 4 4M4 20l1-5L17 3q1-1 2 0l2 2q1 1 0 2L9 19ZM13 20h8',
    ai:'m10 4 2.5 6.5L19 13l-6.5 2.5L10 22l-2.5-6.5L1 13l6.5-2.5ZM19 2v6m-3-3h6'
  };
  const sprite = document.createElementNS('http://www.w3.org/2000/svg','svg');
  sprite.style.display = 'none';
  sprite.innerHTML = Object.entries(glyphs).map(([name, path]) =>
    `<symbol id="i-${name}" viewBox="0 0 24 24"><path d="${path}"/></symbol>`).join('');
  document.body.prepend(sprite);
})();
