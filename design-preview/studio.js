(() => {
  'use strict';

  const byId = id => document.getElementById(id);
  const ids = ['opening', 'phone', 'answer'];
  const originals = ['이 시간에 누구지?', '따르릉', '선배, 아직 가게에 있어요?'];
  const samples = {
    en: {
      name: '영어', text: ["Who's calling this late?", 'THUMP THUMP', 'Teacher, are you still at the store?'],
      suggestions: ["Who's calling this late?", 'RING RING', 'Are you still at the store?'],
      terms: ['Jian', 'senior coworker', 'night shift']
    },
    ja: {
      name: '일본어', text: ['こんな時間に誰だろう？', 'ドン ドン', '先生、まだお店にいますか？'],
      suggestions: ['こんな時間に誰だろう？', 'ジリリリ', '先輩、まだお店にいますか？'],
      terms: ['ジアン', '先輩', '夜勤']
    },
    'zh-TW': {
      name: '대만 번체', text: ['這麼晚了，會是誰？', '砰砰', '老師，您還在店裡嗎？'],
      suggestions: ['這麼晚了，會是誰？', '鈴鈴', '前輩，你還在店裡嗎？'],
      terms: ['智安', '前輩', '夜班']
    },
    'zh-CN': {
      name: '본토 간체', text: ['这么晚了，会是谁？', '砰砰', '老师，您还在店里吗？'],
      suggestions: ['这么晚了，会是谁？', '铃铃', '前辈，你还在店里吗？'],
      terms: ['智安', '前辈', '夜班']
    }
  };
  const defaultTerms = Object.entries(samples).flatMap(([locale, sample]) =>
    ['지안', '선배', '야간 근무'].map((source, i) => ({
      source, target: sample.terms[i], locale, note: ['야간 근무자', '지안보다 먼저 입사한 동료', '작품명'][i]
    }))
  );
  const storageKey = 'cutsai-design-preview-v1';
  const model = { locale: 'en', region: '', terms: defaultTerms, prompts: {}, sources: {}, translations: {} };
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) || 'null');
    if (stored && Object.hasOwn(samples, stored.locale) && Array.isArray(stored.terms)) {
      Object.assign(model, stored);
    }
  } catch { /* 브라우저 저장소가 없어도 현재 창에서 시안을 사용할 수 있다. */ }
  const textKey = () => model.locale === 'en' && model.region ? 'en-' + model.region : model.locale;
  const issues = {
    phone: { kind: '효과음', reason: '전화가 울리는 장면인데 부딪히는 소리로 옮겼어요.' },
    answer: { kind: '호칭', reason: '지안이 함께 일하는 선배를 부르는 장면이에요. 번역의 호칭을 확인하세요.' }
  };
  const drafts = new Map();
  let selected = 'opening';
  let page = '';
  let mobileSide = 'target';
  let toastTimer;
  const narrow = matchMedia('(max-width: 760px)');
  const sheet = byId('sheet');
  const host = byId('stripHost');

  function notify(message) {
    clearTimeout(toastTimer);
    byId('toast').textContent = message;
    toastTimer = setTimeout(() => { byId('toast').textContent = ''; }, 3000);
  }

  function save() {
    try { localStorage.setItem(storageKey, JSON.stringify(model)); }
    catch { notify('브라우저 저장 공간을 쓸 수 없어 이 창에서만 보관해요.'); }
  }

  function panels() {
    const saved = model.translations[textKey()] || {};
    return ids.map((id, i) => ({
      id, art: 'art/panel-' + (i + 1) + '.webp',
      srcText: model.sources[id] ?? originals[i],
      targetText: saved[id]?.text ?? samples[model.locale].text[i],
      vertical: saved[id]?.vertical ?? (model.locale === 'ja' && id !== 'phone'),
      type: id === 'phone' ? 'sfx' : 'speech',
      reviewed: !!saved[id]?.reviewed
    }));
  }

  function showStrip() {
    const top = host.scrollTop;
    window.Strip.mount(host, { panels: panels(), selectedId: selected, mobileSide, onSelect: selectPanel });
    host.scrollTop = top;
    for (const btn of document.querySelectorAll('[data-side].side-choice')) {
      btn.setAttribute('aria-pressed', String(btn.dataset.side === mobileSide));
    }
  }

  function populateInspector() {
    const all = panels();
    const pending = all.filter(panel => issues[panel.id] && !panel.reviewed);
    const count = '확인 필요 ' + pending.length + '건';
    byId('issueJump').querySelector('span').textContent = count;
    byId('issueJump').disabled = !pending.length;
    byId('mobileIssues').querySelector('span').textContent = count;
    const queue = byId('queue');
    queue.replaceChildren();
    for (const panel of pending) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'queue-item';
      if (panel.id === selected) button.setAttribute('aria-current', 'true');
      for (const [style, text] of [
        ['queue-no', (ids.indexOf(panel.id) + 1) + '컷'], ['queue-text', panel.srcText], ['queue-kind', issues[panel.id].kind]
      ]) {
        const span = document.createElement('span');
        span.className = style;
        span.textContent = text;
        button.append(span);
      }
      button.addEventListener('click', () => selectPanel(panel.id));
      queue.append(button);
    }
    const panel = all.find(item => item.id === selected);
    const draft = drafts.get(textKey() + '/' + selected) || panel;
    const issue = panel.reviewed ? null : issues[selected];
    byId('editTitle').textContent = (ids.indexOf(selected) + 1) + '컷 · ' + (panel.type === 'sfx' ? '효과음' : '대사');
    byId('editKind').textContent = panel.reviewed ? '검수 완료' : '선택한 영역';
    byId('reason').hidden = !issue;
    byId('reason').textContent = issue?.reason || '';
    byId('sourceInput').value = draft.srcText;
    byId('targetInput').value = draft.targetText;
    byId('vertical').checked = draft.vertical;
    byId('verticalRow').hidden = model.locale !== 'ja' || panel.type === 'sfx';
    byId('suggestBtn').hidden = !issues[selected];
    byId('originalEffect').hidden = selected !== 'phone';
  }

  function selectPanel(id) {
    selected = id;
    window.Strip.highlight(host, selected);
    const row = host.querySelector('[data-panel="' + id + '"]');
    if (row) host.scrollTop += row.getBoundingClientRect().top - host.getBoundingClientRect().top;
    populateInspector();
    if (narrow.matches && !sheet.open) {
      sheet.append(byId('reviewPanel'));
      sheet.showModal();
    }
  }

  function nextIssue() {
    const pending = panels().filter(panel => issues[panel.id] && !panel.reviewed);
    if (!pending.length) { selectPanel(selected); return; }
    const next = (pending.findIndex(panel => panel.id === selected) + 1) % pending.length;
    selectPanel(pending[next].id);
  }

  function draftFromFields() {
    const draft = {
      srcText: byId('sourceInput').value, targetText: byId('targetInput').value,
      vertical: byId('vertical').checked
    };
    drafts.set(textKey() + '/' + selected, draft);
    return draft;
  }

  function saveEdit(asTerm) {
    const draft = draftFromFields();
    const source = draft.srcText.trim();
    const target = draft.targetText.trim();
    for (const [value, input, warning] of [[source, 'sourceInput', '원문을 입력하세요.'], [target, 'targetInput', '번역문을 입력하세요.']]) {
      if (!value) {
        const element = byId(input);
        element.setCustomValidity(warning);
        element.reportValidity();
        element.setCustomValidity('');
        return;
      }
    }
    if (asTerm) {
      const existing = model.terms.find(term => term.source === source && term.locale === model.locale);
      if (existing && existing.target !== target) {
        notify('같은 원문이 있어요. 용어·인물 검수에서 표기를 수정하세요.');
        return;
      }
      if (!existing) model.terms.push({ source, target, locale: model.locale, note: '1화 · 마지막 호출' });
    }
    if (source !== panels().find(item => item.id === selected).srcText) {
      for (const entries of Object.values(model.translations)) {
        if (entries[selected]) entries[selected].reviewed = false;
      }
    }
    model.sources[selected] = source;
    const translations = model.translations[textKey()] ||= {};
    translations[selected] = { text: target, vertical: draft.vertical, reviewed: true };
    drafts.delete(textKey() + '/' + selected);
    save();
    showStrip();
    populateInspector();
    if (sheet.open) sheet.close();
    notify(asTerm ? '수정본과 작품 용어를 저장했어요.' : '수정본을 저장했어요.');
  }

  function renderPage() {
    const route = location.hash.slice(1);
    page = ['prompts', 'terms'].includes(route) ? route : 'studio';
    const title = { studio: '야간 근무', terms: '용어·인물 검수', prompts: '프롬프트 검수' }[page];
    byId('pageTitle').textContent = title;
    byId('contextText').textContent = page === 'studio' ? '1화 · 마지막 호출' : '야간 근무 · 1화';
    document.title = '컷사이 · ' + (page === 'studio' ? '번역 작업실' : title);
    document.querySelectorAll('nav a').forEach(link => {
      if (link.hash === '#' + page) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
    byId('locale').value = model.locale;
    byId('locale').classList.toggle('wide-locale', model.locale.startsWith('zh'));
    byId('region').value = model.region;
    byId('regionWrap').hidden = model.locale !== 'en';
    byId('studio').hidden = page !== 'studio';
    byId('exportBtn').hidden = page !== 'studio';
    byId('detailHost').hidden = page === 'studio';
    byId('languageLabel').textContent = model.locale === 'en' && model.region ?
      '영어 · ' + byId('region').selectedOptions[0].text : samples[model.locale].name;
    if (page === 'studio') {
      showStrip();
      populateInspector();
    } else {
      window.renderDetails(page, byId('detailHost'), model, {
        save, notify, phoneSource: model.sources.phone ?? originals[1], preparedSource: originals[1]
      });
    }
  }

  byId('issueJump').addEventListener('click', nextIssue);
  byId('mobileIssues').addEventListener('click', nextIssue);
  for (const id of ['sourceInput', 'targetInput', 'vertical']) byId(id).addEventListener('input', draftFromFields);
  byId('suggestBtn').addEventListener('click', () => {
    byId('targetInput').value = samples[model.locale].suggestions[ids.indexOf(selected)];
    draftFromFields();
    byId('targetInput').focus();
  });
  byId('originalEffect').addEventListener('click', () => {
    byId('targetInput').value = byId('sourceInput').value;
    draftFromFields();
    byId('targetInput').focus();
  });
  byId('saveEdit').addEventListener('click', () => saveEdit(false));
  byId('addTerm').addEventListener('click', () => saveEdit(true));
  document.querySelectorAll('.side-switch button').forEach(button => {
    button.classList.add('side-choice');
    button.addEventListener('click', () => {
      mobileSide = button.dataset.side;
      showStrip();
    });
  });
  for (const field of ['locale', 'region']) {
    byId(field).addEventListener('change', () => {
      model[field] = byId(field).value;
      save();
      renderPage();
    });
  }
  byId('exportBtn').addEventListener('click', async () => {
    byId('exportBtn').disabled = true;
    try { await window.Strip.exportPNG(panels()); notify('번역본 PNG를 저장했어요.'); }
    catch { notify('PNG를 저장하지 못했어요. 로컬 미리보기 주소에서 다시 시도하세요.'); }
    finally { byId('exportBtn').disabled = false; }
  });
  document.querySelector('.sheet-close').addEventListener('click', () => sheet.close());
  sheet.addEventListener('close', () => byId('reviewDock').append(byId('reviewPanel')));
  narrow.addEventListener('change', () => { if (!narrow.matches && sheet.open) sheet.close(); });
  window.addEventListener('hashchange', () => { renderPage(); window.scrollTo(0, 0); });
  document.querySelector('.skip').addEventListener('click', event => {
    event.preventDefault();
    byId('main').focus();
  });

  let imageUrl = '';
  const upload = byId('uploadDialog');
  byId('uploadBtn').addEventListener('click', () => upload.showModal());
  byId('closeUpload').addEventListener('click', () => upload.close());
  function clearFile() {
    byId('localImage').removeAttribute('src');
    byId('filePreview').hidden = true;
    byId('fileInfo').textContent = '';
    if (imageUrl) URL.revokeObjectURL(imageUrl);
    imageUrl = '';
  }
  upload.addEventListener('close', () => { clearFile(); byId('imageFile').value = ''; });
  byId('imageFile').addEventListener('change', () => {
    clearFile();
    const file = byId('imageFile').files[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg'].includes(file.type)) {
      byId('fileInfo').textContent = 'PNG 또는 JPEG 이미지를 골라 주세요.';
      return;
    }
    imageUrl = URL.createObjectURL(file);
    const img = byId('localImage');
    img.onload = () => {
      byId('fileInfo').textContent = file.name + ' · ' + img.naturalWidth + ' × ' + img.naturalHeight + ' px';
      byId('filePreview').hidden = false;
    };
    img.onerror = () => { if (imageUrl) byId('fileInfo').textContent = '이미지를 열 수 없어요. 다른 파일을 골라 주세요.'; };
    img.src = imageUrl;
  });
  renderPage();
})();
