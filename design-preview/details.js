(function () {
  'use strict';

  const languages = { en: '영어', ja: '일본어', 'zh-TW': '대만 번체', 'zh-CN': '중국 본토 간체' };
  const countries = { US: '미국', CA: '캐나다', GB: '영국', AU: '호주' };
  const baseInstruction = '원문의 의미와 인물 관계를 유지한다. 대사는 말풍선에 들어갈 길이로 쓴다.';
  const languageInstructions = {
    en: '영어 독자가 자연스럽게 읽을 수 있는 짧은 구어체를 쓴다.',
    ja: '화자의 관계에 맞는 경어와 호칭을 쓰고, 세로쓰기에서도 읽기 쉽게 문장을 나눈다.',
    'zh-TW': '대만에서 쓰는 번체자와 구어체로 옮기고 현지 호칭을 따른다.',
    'zh-CN': '중국 본토에서 쓰는 간체자와 구어체로 옮기고 현지 호칭을 따른다.'
  };
  const ringInstruction = '효과음은 그림 속에서 소리를 내는 대상에 맞춰 옮긴다.';
  const preparedResults = {
    en: ['THUMP THUMP', 'RING RING'], ja: ['ドン ドン', 'ジリリリ'],
    'zh-TW': ['砰砰', '鈴鈴'], 'zh-CN': ['砰砰', '铃铃']
  };

  function node(tag, className, value) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (value !== undefined) element.textContent = value;
    return element;
  }

  function button(text, style, onClick) {
    const element = node('button', 'dv-button ' + style, text);
    element.type = 'button';
    element.addEventListener('click', onClick);
    return element;
  }

  function heading(name, extra) {
    const header = node('div', 'dv-heading');
    header.append(node('h2', '', name));
    if (extra) header.append(extra);
    return header;
  }

  function field(label, element) {
    const wrapper = node('label', 'dv-field');
    wrapper.append(node('span', 'dv-label', label), element);
    return wrapper;
  }

  function editTerm(host, model, helpers, entry, returnFocus) {
    const dialog = node('dialog', 'dv-dialog');
    dialog.setAttribute('aria-labelledby', 'dv-dialog-title');
    const form = node('form');
    const title = node('h3', '', entry ? '용어 수정' : '용어 추가');
    title.id = 'dv-dialog-title';
    const source = node('input');
    const target = node('input');
    const note = node('textarea');
    source.value = entry?.source ?? '';
    target.value = entry?.target ?? '';
    note.value = entry?.note ?? '';
    source.required = true;
    target.required = true;
    source.maxLength = target.maxLength = 180;
    note.rows = 3;
    note.maxLength = 1200;
    const actions = node('div', 'dv-actions');
    const dismiss = button('취소', 'dv-secondary', () => dialog.close());
    const submit = node('button', 'dv-button dv-primary', '저장');
    submit.type = 'submit';
    actions.append(dismiss, submit);
    form.append(title, field('원문', source), field(languages[model.locale] + ' 표기', target), field('인물 관계·메모', note), actions);
    form.addEventListener('input', () => {
      source.setCustomValidity('');
      target.setCustomValidity('');
    });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const value = { source: source.value.trim(), target: target.value.trim(), note: note.value.trim(), locale: model.locale };
      const duplicate = model.terms.some(term => term !== entry && term.locale === model.locale && term.source === value.source);
      if (!value.source || duplicate) source.setCustomValidity(duplicate ? '이미 있는 용어예요.' : '원문을 입력해 주세요.');
      if (!value.target) target.setCustomValidity('번역 표기를 입력해 주세요.');
      if (!form.reportValidity()) return;
      if (entry) Object.assign(entry, value);
      else model.terms.push(value);
      helpers.save();
      dialog.close();
      renderTerms(host, model, helpers);
      const edits = Array.from(host.querySelectorAll('[data-term-edit]'));
      edits.find(edit => edit.dataset.termEdit === value.source)?.focus();
      helpers.notify('작품 용어에 저장했어요.');
    });
    dialog.addEventListener('close', () => {
      dialog.remove();
      if (returnFocus.isConnected) returnFocus.focus();
    }, { once: true });
    dialog.append(form);
    host.append(dialog);
    dialog.showModal();
    source.focus();
  }

  function renderTerms(host, model, helpers) {
    const wrap = node('div', 'dv-wrap dv-terms');
    const glossary = node('section', 'dv-card');
    const add = button('용어 추가', 'dv-primary', () => editTerm(host, model, helpers, null, add));
    glossary.append(heading('작품 용어', add));
    const records = model.terms.filter(term => term.locale === model.locale);
    if (records.length) {
      const table = node('table', 'dv-table');
      const head = table.createTHead().insertRow();
      ['원문', languages[model.locale] + ' 표기', '메모', ''].forEach(label => {
        const th = node('th', '', label);
        th.scope = 'col';
        if (!label) th.setAttribute('aria-label', '수정');
        head.append(th);
      });
      const body = table.createTBody();
      records.forEach(term => {
        const row = body.insertRow();
        const source = node('th', '', term.source);
        source.scope = 'row';
        row.append(source);
        const translation = row.insertCell();
        translation.textContent = term.target;
        translation.lang = model.locale;
        row.insertCell().textContent = term.note || '—';
        const edit = button('수정', 'dv-text-button', () => editTerm(host, model, helpers, term, edit));
        edit.dataset.termEdit = term.source;
        edit.setAttribute('aria-label', term.source + ' 수정');
        row.insertCell().append(edit);
      });
      glossary.append(table);
    } else glossary.append(node('p', 'dv-empty', '이 언어에 저장한 용어가 없어요.'));

    const people = node('aside', 'dv-card dv-people');
    people.append(heading('인물 관계'));
    const still = node('img', 'dv-still');
    still.src = 'art/panel-3.webp';
    still.alt = '야간 근무 중 빨간 수화기를 든 지안';
    people.append(still);
    const list = node('dl', 'dv-profiles');
    [['지안', '편의점 야간 근무자'], ['선배', '지안과 같은 매장에서 일하는 선임']].forEach(([name, role]) => {
      const item = records.find(term => term.source === name);
      const term = node('dt', '', name);
      if (item) term.append(node('span', '', item.target));
      list.append(term, node('dd', '', item?.note || role));
    });
    people.append(list);
    wrap.append(glossary, people);
    host.replaceChildren(wrap);
  }

  function instructionLayers(model) {
    const layers = [{ key: 'base', label: '기본 지시', value: baseInstruction },
      { key: model.locale, label: languages[model.locale] + ' 공통 지시', value: languageInstructions[model.locale] }];
    if (model.locale === 'en' && countries[model.region]) {
      const country = countries[model.region];
      layers.push({ key: 'en-' + model.region, label: country + ' 지시', value: country + ' 영어의 철자와 일상 표현을 사용한다.' });
    }
    return layers;
  }

  function preparedOutput(values, layers, locale) {
    const standard = layers.map(layer => layer.value).join('\n');
    const tested = values.join('\n');
    const cleaned = tested.split('\n').map(line => line.trim()).filter(line => line !== ringInstruction && line !== '').join('\n');
    if (cleaned !== standard) return '직접 쓴 지시의 결과는 GPT 연결 후 확인할 수 있어요.';
    return preparedResults[locale][tested.split('\n').some(line => line.trim() === ringInstruction) ? 1 : 0];
  }

  function renderPrompts(host, model, helpers) {
    const wrap = node('div', 'dv-wrap dv-prompts');
    const editor = node('section', 'dv-card dv-editor');
    const layers = instructionLayers(model);
    let saved = layers.map(layer => model.prompts[layer.key] ?? layer.value);
    const inputs = [];
    const note = node('span', 'dv-status', '저장됨');
    note.setAttribute('role', 'status');
    editor.append(heading('번역 지시', note));
    const form = node('form', 'dv-prompt-form');
    const preview = node('p', 'dv-composed');
    const result = node('div', 'dv-comparison');
    result.setAttribute('aria-live', 'polite');
    const apply = node('button', 'dv-button dv-primary', '지시 저장');
    apply.type = 'submit';
    const values = () => inputs.map(input => input.value.trim());
    function update() {
      const draft = values();
      preview.textContent = draft.join('\n\n');
      const changed = draft.some((text, index) => text !== saved[index]);
      apply.disabled = !changed;
      note.textContent = changed ? '수정 중' : '저장됨';
      result.replaceChildren();
    }
    layers.forEach((layer, index) => {
      const input = node('textarea');
      input.rows = 3;
      input.value = saved[index];
      input.required = true;
      input.maxLength = 4000;
      input.addEventListener('input', () => { input.setCustomValidity(''); update(); });
      inputs.push(input);
      form.append(field(layer.label, input));
    });
    const full = node('details', 'dv-disclosure');
    full.append(node('summary', '', '합쳐진 지시 보기'), preview);
    form.append(full);
    const actions = node('div', 'dv-actions');
    actions.append(apply);
    form.append(actions);
    form.addEventListener('submit', event => {
      event.preventDefault();
      inputs.forEach(input => input.setCustomValidity(input.value.trim() ? '' : '지시를 입력해 주세요.'));
      if (!form.reportValidity()) return;
      saved = values();
      layers.forEach((layer, index) => { model.prompts[layer.key] = saved[index]; });
      helpers.save();
      update();
      helpers.notify('번역 지시를 저장했어요.');
    });
    editor.append(form);

    const sample = node('section', 'dv-card dv-sample');
    sample.setAttribute('aria-label', '컷 시험');
    sample.append(heading('컷 시험', node('span', 'dv-muted', '준비된 예시')));
    const still = node('img', 'dv-still');
    still.src = 'art/panel-2.webp';
    still.alt = '편의점에서 빨간 전화기가 울리는 장면';
    sample.append(still);
    const body = node('div', 'dv-sample-body');
    body.append(node('p', 'dv-muted', '1화 · 2컷 · 효과음'), node('p', 'dv-sound', helpers.phoneSource), node('p', 'dv-sample-instruction', ringInstruction));
    const sampleActions = node('div', 'dv-sample-actions');
    sampleActions.append(button('예시 지시 넣기', 'dv-secondary', () => {
      const input = inputs[1];
      if (!input.value.split('\n').some(line => line.trim() === ringInstruction)) {
        input.value = [input.value.trimEnd(), ringInstruction].filter(Boolean).join('\n');
        input.setCustomValidity('');
        update();
      }
      input.focus();
    }), button('같은 컷 비교', 'dv-secondary', () => {
      if (helpers.phoneSource !== helpers.preparedSource) {
        result.textContent = '수정한 원문의 결과는 GPT 연결 후 확인할 수 있어요.';
        return;
      }
      const before = preparedOutput(saved, layers, model.locale);
      const after = preparedOutput(values(), layers, model.locale);
      result.replaceChildren();
      [['저장된 지시', before], ['현재 지시', after]].forEach(([label, output]) => {
        const item = node('div');
        const text = node('strong', '', output);
        if (preparedResults[model.locale].includes(output)) text.lang = model.locale;
        item.append(node('span', '', label), text);
        result.append(item);
      });
    }));
    body.append(sampleActions, result);
    sample.append(body);
    wrap.append(editor, sample);
    host.replaceChildren(wrap);
    update();
  }

  window.renderDetails = function (page, host, model, helpers) {
    if (page === 'terms') renderTerms(host, model, helpers);
    if (page === 'prompts') renderPrompts(host, model, helpers);
  };
})();
