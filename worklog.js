(() => {
  'use strict';
  const file = 'data/worklog.json';
  const endpoint = 'https://api.github.com/repos/kjp9204-oss/jaepil-board/contents/' + file;
  const devices = ['집컴', '노트북'];
  const authors = ['를르슈', 'C.C'];
  const signature = (value) => JSON.stringify(value);
  let root, records = [], roster = [], ready = false, loading = false, saving = false, pending;
  let form, chat, feedback, list, count, search, details, keySection, keyInput, submit, refreshButton;
  const awaitingPages = new Map();

  function el(tag, content, className) {
    const node = document.createElement(tag);
    if (content !== undefined) node.textContent = content;
    if (className) node.className = className;
    return node;
  }
  function today() {
    const parts = new Intl.DateTimeFormat('en', {
      timeZone:'Asia/Seoul', year:'numeric', month:'2-digit', day:'2-digit'
    }).formatToParts(new Date());
    const part = type => parts.find(item => item.type === type).value;
    return [part('year'),part('month'),part('day')].join('-');
  }
  function validDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const d = new Date(value + 'T00:00:00Z');
    return Number.isFinite(d.getTime()) && d.toISOString().slice(0,10) === value;
  }
  function checkedDocument(doc) {
    if (doc?.version !== 1 || !Array.isArray(doc.entries)) throw Error('기록 파일 형식을 확인해 주세요.');
    const ids = new Set();
    for (const row of doc.entries) {
      if (!row || !devices.includes(row.device) || !authors.includes(row.author) ||
          !validDate(row.date) || ['key','chat','work','result'].some(k => typeof row[k] !== 'string' || !row[k].trim()) ||
          ids.has(row.key)) throw Error('기존 기록 형식을 확인해 주세요.');
      ids.add(row.key);
    }
    return doc;
  }
  function message(text) { feedback.textContent = text; }
  function setOptions(select, values, previous) {
    select.replaceChildren(...values.map(v => new Option(v,v)));
    if (values.includes(previous)) select.value = previous;
  }
  function chatOptions() {
    const pc = roster.find(x => (x.label || x.pc) === form.elements.device.value);
    const byActor = form.elements.author.value === 'C.C' ? 'Claude' : 'ChatGPT';
    const names = (pc?.chats || []).filter(c => c.tool === byActor).map(c => c.name);
    setOptions(chat, [...new Set(names)], chat.value);
    if (!names.length) chat.add(new Option('등록된 대화가 없습니다',''));
  }
  function paint() {
    const term = search.value.trim().toLocaleLowerCase('ko');
    const filtered = records.filter(row => !term || row.chat.toLocaleLowerCase('ko').includes(term));
    count.textContent = ready ? filtered.length + '건' : '';
    list.replaceChildren();
    if (!ready) return;
    for (const device of devices) {
      const panel = el('section',undefined,'wl-pc');
      panel.append(el('h3',device + '에서 처리한 일'));
      for (const author of authors) {
        const block = el('section',undefined,'wl-author');
        block.append(el('h4',author));
        const byChat = new Map();
        const rows = filtered.filter(row => row.device === device && row.author === author)
          .sort((a,b)=>b.date.localeCompare(a.date));
        for (const row of rows) {
          if (!byChat.has(row.chat)) byChat.set(row.chat, []);
          byChat.get(row.chat).push(row);
        }
        if (!rows.length) block.append(el('p',term ? '검색 결과가 없습니다.' : '아직 기록이 없습니다.','wl-muted'));
        for (const [name, history] of byChat) {
          const group = el('details', undefined, 'wl-chat');
          group.open = Boolean(term) || byChat.size <= 3;
          const heading = el('summary');
          heading.append(el('strong', name), el('span',history.length + '건','wl-muted'));
          group.append(heading);
          const entries = el('ol');
          for (const row of history) {
            const item = el('li');
            const date = el('time',row.date);
            date.dateTime = row.date;
            item.append(date,el('p',row.work,'wl-work'),el('p',row.result,'wl-result'));
            entries.append(item);
          }
          group.append(entries);
          block.append(group);
        }
        panel.append(block);
      }
      list.append(panel);
    }
  }
  async function fetchList() {
    if (loading || saving) return;
    loading = true;
    refreshButton.disabled = true;
    try {
      const response = await fetch(file,{cache:'no-store'});
      if (!response.ok) throw Error('기록을 불러오지 못했습니다.');
      const published = checkedDocument(await response.json()).entries;
      for (const row of published) awaitingPages.delete(row.key);
      records = [...awaitingPages.values(), ...published];
      ready = true;
      paint();
      message('');
    } catch (e) { message(e.message + ' 잠시 후 기록 새로고침을 눌러 주세요.'); }
    finally { loading = false; refreshButton.disabled = false; }
  }
  async function append(entry, key) {
    const headers = {Authorization:'Bearer ' + key,Accept:'application/vnd.github+json'};
    for (let attempt=0; attempt<3; attempt++) {
      const get = await fetch(endpoint + '?ref=main',{cache:'no-store',headers});
      if (!get.ok) throw writeError(get.status);
      const blob = await get.json();
      const doc = checkedDocument(JSON.parse(b64d(blob.content)));
      const existing = doc.entries.find(r => r.key === entry.key);
      if (existing) {
        if (signature(existing) !== signature(entry)) throw Error('같은 기록 키의 내용이 다릅니다. 새로고침 후 확인해 주세요.');
        return doc.entries;
      }
      doc.entries.unshift(entry);
      const put = await fetch(endpoint,{method:'PUT',headers:{...headers,'Content-Type':'application/json'},
        body:JSON.stringify({message:'[재필보드] ' + entry.device + ' ' + entry.author + ' 대화 작업 기록',
          sha:blob.sha,branch:'main',content:b64e(JSON.stringify(doc,null,2)+'\n')})});
      if (put.ok) return doc.entries;
      if (put.status !== 409) throw writeError(put.status);
    }
    throw Error('다른 기록이 동시에 추가됐습니다. 작성한 내용으로 다시 저장해 주세요.');
  }
  function writeError(status) {
    if ([401,403,404].includes(status)) {
      keySection.hidden = false;
      return Error('저장소에 접근할 수 없습니다. 쓰기 권한이 있는 GitHub 키를 입력해 주세요 (' + status + ').');
    }
    return Error('저장 결과를 확인하지 못했습니다 (' + status + '). 작성한 내용으로 다시 시도해 주세요.');
  }
  async function save(event) {
    event.preventDefault();
    if (saving) return;
    if (loading) {message('기록을 불러오는 중입니다. 잠시 후 저장해 주세요.');return;}
    const fields = form.elements;
    const value = {device:fields.device.value,author:fields.author.value,chat:chat.value.trim(),
      date:fields.date.value,work:fields.work.value.trim(),result:fields.result.value.trim()};
    if (!value.chat || !value.work || !value.result || !validDate(value.date)) {message('대화 이름·날짜·한 일·결과를 입력해 주세요.');return;}
    const key = keyInput.value.trim() || getKey();
    if (!key) {keySection.hidden=false;keyInput.focus();message('공개 저장에는 이 저장소에 쓰기 권한이 있는 GitHub 키가 필요합니다.');return;}
    const stamp = signature(value);
    if (pending?.stamp !== stamp) pending = {stamp,entry:{key:crypto.randomUUID(),...value}};
    saving = true;
    for (const control of form.elements) control.disabled = true;
    submit.disabled = true;
    refreshButton.disabled = true;
    message('공개 기록을 저장하고 있습니다.');
    try {
      records = await append(pending.entry,key);
      awaitingPages.set(pending.entry.key,pending.entry);
      ready = true;
      fields.work.value = ''; fields.result.value = ''; keyInput.value = ''; pending = null;
      search.value = value.chat; paint();
      details.open = false;
      message('공개 기록을 저장했습니다. 검색란에 방금 기록한 대화 이름이 표시됩니다.');
    } catch (e) {message(e.message || '저장 결과를 확인하지 못했습니다. 같은 내용으로 다시 시도해 주세요.');}
    finally { saving = false; for (const control of form.elements) control.disabled = false; refreshButton.disabled = false; }
  }
  function labeled(caption,control,name) {
    const label = el('label',caption);
    control.name = name;
    label.append(control);
    return label;
  }
  function build() {
    root.classList.add('wl');
    const header = el('div',undefined,'wl-head');
    const title = el('h2','대화별 업무 기록');
    count = el('span','','wl-muted');
    refreshButton = el('button','기록 새로고침','wl-small');
    refreshButton.type='button'; refreshButton.onclick=fetchList;
    header.append(title,count,refreshButton);
    search=el('input');search.type='search';search.placeholder='기록을 찾을 대화 이름';search.setAttribute('aria-label','대화 이름으로 기록 검색');search.oninput=paint;
    details=el('details',undefined,'wl-entry');details.append(el('summary','업무 기록 추가'));
    form=el('form');form.onsubmit=save;
    const filters=el('div',undefined,'wl-fields');
    const device=el('select'),author=el('select');chat=el('select');chat.required=true;
    setOptions(device,devices);setOptions(author,authors);
    const date=el('input');date.type='date';date.required=true;date.value=today();
    filters.append(labeled('기기',device,'device'),labeled('담당',author,'author'),labeled('대화 이름',chat,'chat'),labeled('작업 날짜',date,'date'));
    device.onchange=chatOptions;author.onchange=chatOptions;
    const work=el('textarea'), result=el('textarea');
    for (const field of [work,result]) {field.rows=2;field.maxLength=300;field.required=true;}
    keySection=el('div');keySection.hidden=Boolean(getKey());keyInput=el('input');keyInput.type='password';keyInput.autocomplete='off';
    keySection.append(labeled('이 저장소의 GitHub 쓰기 키 (이번 저장에만 사용)',keyInput,'writeKey'));
    submit=el('button','전광판에 공개 저장');submit.type='submit';
    form.append(filters,labeled('한 일',work,'work'),labeled('결과 · 현재 단계',result,'result'),
      el('p','공개 전광판에 실을 업무 요약만 입력해 주세요.','wl-muted'),keySection,submit);
    details.append(form);
    feedback=el('p','','wl-feedback');feedback.setAttribute('role','status');
    list=el('div',undefined,'wl-grid');
    root.append(header,search,details,feedback,list);
    chatOptions();fetchList();
  }
  window.BoardWorklog = {mount(host,homeData) {
    if (!host) return;
    const next = homeData?.pcs;
    if (next) roster = next;
    if (root !== host) {root=host;build();}
    else if (next && !saving) chatOptions();
  }};
})();
