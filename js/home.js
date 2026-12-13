// 分页始终保留原分组下标，同名的听力和阅读章节互不影响。
function filterChapters(sections, type, query) {
  const keyword = query.trim().toLowerCase();
  return sections.map((section, index) => ({section, index})).filter(({section}) =>
    (type === 'all' || section.type === type) && section.title.toLowerCase().includes(keyword));
}

const Home = (() => {
  const byId = id => document.getElementById(id);
  const search = byId('chapterSearch');
  const filters = byId('chapterFilters');
  const pages = byId('chapterPages');
  const rows = byId('chapterRows');
  const labels = { reading: '阅读', listening: '听力', custom: '其他' };
  const pageSize = 6;
  let bankId, type = 'all', page = 0;

  function renderChapters() {
    const results = filterChapters(allSections, type, search.value);
    const pageCount = Math.ceil(results.length / pageSize);
    page = Math.max(0, Math.min(page, pageCount - 1));
    const start = page * pageSize;
    rows.replaceChildren();
    for (const {section, index} of results.slice(start, start + pageSize)) {
      const done = countDone(section.questions);
      const total = section.questions.length;
      const percent = total ? done / total * 100 : 0;
      const row = document.createElement('button');
      row.className = 'chapter-row';
      const listening = section.type === 'listening';
      row.innerHTML = `
        <span class="chapter-icon ${listening ? 'blue' : 'mint'}"><svg class="icon" aria-hidden="true"><use href="#i-${listening ? 'listen' : 'book'}"/></svg></span>
        <strong></strong>
        <span class="chapter-meter"><i style="width:${percent}%"></i></span>
        <span class="count">${done} / ${total}</span>
        <span class="go">${percent === 100 ? '重练' : done ? '继续' : '练习'}<svg class="icon" aria-hidden="true"><use href="#i-next"/></svg></span>`;
      row.querySelector('strong').textContent = section.title;
      row.title = section.title;
      row.disabled = !total;
      row.onclick = () => resume(index);
      rows.append(row);
    }
    if (!results.length) {
      const reset = document.createElement('button');
      reset.className = 'reset-search';
      reset.textContent = '没有匹配的章节，清除筛选';
      reset.onclick = () => { search.value = ''; chooseFilter('all'); };
      rows.append(reset);
    }
    pages.hidden = pageCount <= 1;
    pages.replaceChildren();
    if (!pages.hidden) {
      for (let i = 0; i < pageCount; i++) {
        if (pageCount > 6 && i && i < pageCount - 1 && Math.abs(i - page) > 1) {
          if (i === page - 2 || i === page + 2) pages.append('…');
          continue;
        }
        const button = document.createElement('button');
        button.textContent = i + 1;
        button.setAttribute('aria-label', '第 ' + (i + 1) + ' 页');
        if (page === i) button.setAttribute('aria-current','page');
        button.onclick = () => {
          page = i;
          renderChapters();
          filters.scrollIntoView({block:'nearest'});
          pages.querySelector('[aria-current]')?.focus({preventScroll:true});
        };
        pages.append(button);
      }
    }
  }

  function chooseFilter(next) {
    type = next;
    page = 0;
    for (const button of filters.children) button.setAttribute('aria-pressed', button.dataset.type === type);
    renderChapters();
  }

  function resume(index) {
    if (!currentBank) return openUploadModal();
    const section = allSections[index];
    selectMode(section ? section.title : 'all', 'sequential', index, true);
  }

  function render(stats) {
    const {total, answered, wrong, starred, accuracy, percent, unscored} = stats;
    const name = currentBank?.name || '请选择题库';
    const values = {
      homeBank: currentBank?.builtin ? name.replace('（内置示例）','') : name,
      bankType: currentBank?.builtin ? '内置示例' : '自建题库',
      homeSections: allSections.length, homeTotal: total, homeDone: answered,
      homeLeft: total - answered, homeWrong: wrong, homeStar: starred, homeAcc: accuracy,
      homePercent: percent + '%', examHint: '限时 ' + EXAM_LIMIT_SECONDS / 60 + ' 分钟',
      unscored: unscored + ' 道已练习题目无标准答案，未计入正确率。'
    };
    for (const [id,value] of Object.entries(values)) byId(id).textContent = value;
    byId('homeBank').title = name;
    byId('unscored').hidden = !unscored;
    byId('homeRing').style.setProperty('--progress', percent + '%');
    byId('resumePractice').querySelector('span').textContent = !answered ? '开始刷题' : answered === total ? '重新练习' : '继续刷题';
    if (bankId !== currentBank?.id) {
      bankId = currentBank?.id;
      type = 'all';
      page = 0;
      search.value = '';
    }
    const types = new Set(allSections.map(s => s.type));
    if (!types.has(type)) type = 'all';
    filters.replaceChildren();
    filters.hidden = types.size < 2;
    if (!filters.hidden) {
      for (const key of ['all', ...types]) {
        const button = document.createElement('button');
        button.textContent = key === 'all' ? '全部' : Object.hasOwn(labels,key) ? labels[key] : key;
        button.dataset.type = key;
        button.setAttribute('aria-pressed', key === type);
        button.onclick = () => chooseFilter(key);
        filters.append(button);
      }
    }
    renderChapters();
  }

  byId('resumePractice').onclick = () => resume();
  search.oninput = () => { page = 0; renderChapters(); };
  return {render};
})();
