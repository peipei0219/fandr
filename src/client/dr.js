// DR ページの操作: 本文コピーと印刷
const text = JSON.parse(document.getElementById('dr-text').textContent);

document.querySelector('[data-copy]')?.addEventListener('click', async (e) => {
  const button = e.currentTarget;
  const label = button.textContent;
  try {
    await navigator.clipboard.writeText(text);
    button.textContent = 'コピーしました';
  } catch {
    button.textContent = 'コピーできませんでした';
  }
  setTimeout(() => { button.textContent = label; }, 2000);
});

document.querySelector('[data-print]')?.addEventListener('click', () => window.print());
