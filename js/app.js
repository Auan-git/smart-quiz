document.addEventListener('keydown', e => {
  const modal = document.querySelector('.modal-overlay.show');
  if (e.key === 'Escape') {
    if (modal) closeModal(modal.id);
    else if (document.querySelector('.sidebar.open')) toggleSidebar();
    return;
  }
  if (modal && e.key === 'Tab') {
    const controls = [...modal.querySelectorAll('button,input,textarea,select,a[href]')]
      .filter(el => !el.disabled && el.getClientRects().length);
    const first = controls.at(0), last = controls.at(-1);
    if (e.shiftKey && e.target === first || !e.shiftKey && e.target === last) {
      e.preventDefault();
      (e.shiftKey ? last : first)?.focus();
    }
  }
  if (modal || e.isComposing || e.altKey || e.ctrlKey || e.metaKey ||
      e.target.matches('input,textarea,select,[contenteditable]') ||
      document.body.dataset.view !== 'practice' || examState?.submitted) return;

  if (e.key === 'ArrowLeft') { e.preventDefault(); prevQuestion(); return; }
  if (e.key === 'ArrowRight') { e.preventDefault(); nextQuestion(); return; }
  if (!/^[1-8a-h]$/i.test(e.key)) return;
  // 快捷键与屏幕上的选项保持一致，复用点击行为（包括多选和打乱）。
  const index = /^[1-8]$/.test(e.key) ? Number(e.key) - 1 : e.key.toUpperCase().charCodeAt(0) - 65;
  document.querySelectorAll('#questionContent .option-item')[index]?.click();
});

window.matchMedia('(max-width: 820px)').addEventListener('change', () => {
  document.getElementById('sidebar').classList.remove('open');
  document.getElementById('overlay').classList.remove('show');
});

applyTheme();
loadQuestions();
initSync();
