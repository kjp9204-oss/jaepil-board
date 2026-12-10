'use strict';

const el = id => document.getElementById(id);
const channelSpec = {
  culture: { root: 'cml/posts', image: '04_이미지' },
  medical: { root: 'medical/posts', image: 'medical/media' }
};
const textEncoder = new TextEncoder();
const plainDecoder = new TextDecoder('utf-8', { fatal: true });
const segment = value => value.split('/').map(encodeURIComponent).join('/');
let connection = null, selected = '', mode = '', current = null, visual = null;
let busy = false, builtPath = '';
const status = message => { el('status').textContent = message; };
const value = id => el(id).value;
const option = (value, label) => new Option(label, value);
const publicOwner = 'kjp9204-oss';
const memoryKey = 'jaepil-board.blog.connection.v1';
function forgetConnection() {
  try { localStorage.removeItem(memoryKey); } catch {}
  el('forget').hidden=true;el('remember').checked=false;
}
function rememberConnection(config) {
  if (!el('remember').checked) { forgetConnection();return; }
  try {
    localStorage.setItem(memoryKey,JSON.stringify({repo:config.repo,branch:config.branch}));
    el('forget').hidden=false;
  } catch { el('remember').checked=false; }
}
function restoreConnection() {
  try {
    const stored=JSON.parse(localStorage.getItem(memoryKey)||'null');
    if (!stored || typeof stored.repo!=='string' || typeof stored.branch!=='string') return;
    el('repo').value=stored.repo;el('branch').value=stored.branch;
    coordinates();
    el('forget').hidden=false;el('remember').checked=true;
  } catch { forgetConnection(); }
}
el('remember').onchange=()=>{if(!el('remember').checked)forgetConnection();};
el('forget').onclick=()=>{forgetConnection();el('repo').value='';el('branch').value='';status('이 기기에 기억한 저장소와 브랜치를 지웠습니다.');};

function coordinates() {
  const repo = value('repo').trim().replace(/^https:\/\/github\.com\//i, '').replace(/\/$/, '').replace(/\.git$/i, '');
  const branch = value('branch').trim();
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || repo.split('/').some(p => p === '.' || p === '..') || !branch || /[\s~^:?*[\]\\#%\x00-\x1f]/.test(branch) || branch.includes('..') || branch.includes('@{') || branch.split('/').some(p => !p || p.startsWith('.') || p.endsWith('.') || p.endsWith('.lock'))) throw Error('저장소와 브랜치 이름을 확인하세요.');
  if (repo.toLowerCase().startsWith(publicOwner + '/') && /^(jaepil-board|controlmylife)$/i.test(repo.split('/')[1])) throw Error('작업 저장소에는 비공개 저장소를 지정하세요.');
  return { repo, branch };
}

class ApiError extends Error {
  constructor(code) {
    super(({401:'GitHub 인증이 만료되었거나 토큰이 유효하지 않습니다.',403:'이 작업에 대한 GitHub 권한이나 API 사용 한도를 확인하세요.',404:'파일·브랜치가 없거나 이 토큰에 접근 권한이 없습니다.',409:'다른 변경 사항이 먼저 저장되었습니다. 현재 편집본을 내려받고 최신본을 다시 여세요.',422:'브랜치 보호, 파일 충돌 또는 저장 조건을 확인하세요. GitHub에서 변경 제안을 열 수 있습니다.'})[code] || 'GitHub가 요청을 처리하지 못했습니다.');
    this.code = code;
  }
}

async function api(suffix, options = {}) {
  const url = 'https://api.github.com/repos/' + segment(connection.repo) + suffix;
  const res = await fetch(url, { ...options, cache:'no-store', redirect:'error', credentials:'omit', referrerPolicy:'no-referrer', headers:{ Accept:'application/vnd.github+json', 'X-GitHub-Api-Version':'2022-11-28', Authorization:'Bearer ' + connection.token, ...(options.body ? {'Content-Type':'application/json'} : {}) } });
  if (!res.ok) throw new ApiError(res.status);
  return res.json();
}

function getFile(path) {
  return api('/contents/' + segment(path) + '?ref=' + encodeURIComponent(connection.branch));
}
async function content(file) {
  if (file.type !== 'file' || !file.sha || file.size > 18 * 1024 * 1024) throw Error('이 파일은 GitHub에서 직접 열거나 내려받아 주세요.');
  if (file.encoding === 'base64' && typeof file.content === 'string') return file.content.replace(/\s/g,''); 
  const blob = await api('/git/blobs/' + encodeURIComponent(file.sha));
  return blob.content.replace(/\s/g,'');
}
function decode(encoded) {
  return plainDecoder.decode(Uint8Array.from(atob(encoded), c => c.charCodeAt(0)));
}
function encode(text) {
  const data = textEncoder.encode(text);
  if (data.length > 18 * 1024 * 1024) throw Error('파일이 커서 전광판에서 저장할 수 없습니다. 내려받은 파일을 GitHub에서 추가하세요.');
  let binary = '';
  for (let i=0;i<data.length;i+=8192) binary += String.fromCharCode(...data.subarray(i,i+8192));
  return btoa(binary);
}
function link(id, path, visible = true) {
  const a = el(id);
  a.hidden = !visible;
  if (visible) { a.href = 'https://github.com/' + segment(connection.repo) + path; a.target='_blank'; a.rel='noopener noreferrer'; }
  else a.removeAttribute('href');
}
function siteLinks() {
  const b = segment(connection.branch), ref = '?q=' + encodeURIComponent('is:pr is:open base:' + connection.branch);
  const spec = channelSpec[value('channel')];
  link('web-repo','/tree/' + b);
  link('web-prs','/pulls' + ref, false); // 2026-12-10 PR 방식 미사용
  link('web-history','/commits/' + b);
  link('web-guide','/blob/' + b + '/README.md');
  link('web-built','/tree/' + b + '/' + segment(builtPath),!!builtPath);
  link('web-folder','/tree/' + b + '/' + segment(spec.root));
  link('web-new','/new/' + b + '/' + segment(spec.root));
  const imgPath = value('channel') === 'medical' ? spec.image : selected + '/' + spec.image;
  link('web-images','/tree/' + b + '/' + segment(imgPath), !!selected);
  link('web-edit','/edit/' + b + '/' + segment(current?.path || ''), !!current && !current.isFallback);
}
function setBusy(state) {
  busy = state;
  for (const id of ['channel','story','kind','disconnect','save','copy','download','web']) el(id).disabled=state;
  el('connection').querySelector('[type=submit]').disabled=state;
  el('text-editor').inert=state;
  el('visual-editor').inert=state;
}
async function task(fn) {
  if (busy) return;
  setBusy(true);
  try { await fn(); }
  catch (err) { status(err instanceof TypeError ? 'GitHub에 연결할 수 없습니다. 연결 상태를 확인한 뒤 다시 시도하세요.' : err.message); }
  finally { setBusy(false); }
}
function dropEditor() {
  if (visual) visual.destroy();
  visual=null;current=null;
  el('visual-editor').replaceChildren();el('visual-editor').hidden=true;el('text-editor').hidden=true;
  el('draft').value='';el('title-field').value='';el('summary-field').value='';
  el('file-path').textContent='';
}
function dirty() {
  if (!current) return false;
  if (visual) return visual.dirty;
  if (mode==='meta') return value('title-field')!==current.meta.title || value('summary-field')!==(current.meta.summary || '');
  return !el('text-editor').hidden && value('draft')!==current.text;
}
const discard = () => !dirty() || window.confirm('아직 저장하지 않은 편집 내용이 있습니다. 이동할까요?');
function reset() {
  dropEditor(); connection=null;selected='';mode='';builtPath='';
  el('credential').value='';el('story').replaceChildren();el('kind').replaceChildren();el('editing').hidden=true;
  el('workspace').hidden=true;el('setup').hidden=false;el('workspace-name').textContent='';el('branch-name').textContent='';
  for (const a of el('workspace').querySelectorAll('a')) a.removeAttribute('href');
}
async function connect(direct) {
  if (!el('connection').reportValidity()) return;
  const config=coordinates(), token=direct ? value('credential').trim() : '';
  el('credential').value='';
  if (direct && !token) throw Error('GitHub 웹에서 작업하거나, 전광판 직접 편집용 접근 토큰을 입력하세요.');
  connection={...config,token};
  try {
    if (direct) {
      const repo=await api('');
      if (repo.private!==true) throw Error('직접 편집은 비공개 저장소에서만 사용할 수 있습니다.');
      await api('/branches/' + encodeURIComponent(config.branch));
    }
    el('channel').value='culture';el('workspace-name').textContent=config.repo;el('branch-name').textContent=config.branch;
    el('workspace').hidden=false;el('setup').hidden=true;el('story-wrap').hidden=!direct;
    await listStories();
    rememberConnection(config);
  } catch(err) { reset(); throw err; }
}
async function listStories() {
  dropEditor();selected='';mode='';builtPath='';el('story').replaceChildren();el('editing').hidden=true;siteLinks();
  if (!connection.token) { status('GitHub에서 글 목록을 열고 수정할 파일의 연필 버튼을 선택하세요. 편집 브랜치에 바로 커밋합니다(새 브랜치·PR 없음).'); return; }
  const type=value('channel'),spec=channelSpec[type];
  let entries;
  try { entries=await getFile(spec.root); }
  catch(err) {
    if (!(err instanceof ApiError) || err.code!==404) throw err;
    status('선택한 분야에 등록된 원고가 없습니다.');return;
  }
  const relevant=entries.filter(f=>type==='culture' ? f.type==='dir' : f.type==='file' && /\.html$/i.test(f.name) && !f.name.endsWith('.편집시안.html')).sort((a,b)=>a.name.localeCompare(b.name,'ko'));
  if (!relevant.length) {status('선택한 분야에 등록된 원고가 없습니다.');return;}
  el('story').append(option('','원고 선택'));
  for (const item of relevant) el('story').append(option(item.path,item.name));
  status(relevant.length + '개의 원고가 있습니다.');
}
async function chooseStory() {
  dropEditor();selected=value('story');mode='';builtPath='';el('editing').hidden=!selected;siteLinks();
  if (!selected) return;
  if (value('channel')==='culture') {
    const folder=selected+'/05_완성본';
    try {
      const versions=await getFile(folder);
      if (Array.isArray(versions)) {
        for (const version of versions) {
          if (version.type==='file' && /\.html$/i.test(version.name)) {builtPath=folder;break;}
          if (version.type!=='dir') continue;
          const items=await getFile(version.path);
          if (Array.isArray(items) && items.some(item=>item.type==='file' && /\.html$/i.test(item.name))) {builtPath=folder;break;}
        }
      }
    } catch(err) {
      if (!(err instanceof ApiError) || err.code!==404) throw err;
    }
    siteLinks();
  }
  const kinds=value('channel')==='culture' ? [['body','원고 본문 · Markdown'],['visual','지면 편집 · HTML'],['meta','제목·소개'],['evidence','근거 기록'],['bodyReview','본문 검수 메모'],['imageReview','이미지 검수 메모']] : [['visual','지면 편집 · HTML'],['source','원본 HTML 소스']];
  el('kind').replaceChildren(...kinds.map(k=>option(...k)));
  await loadEditor();
}
const names={evidence:'01_근거기록.md',body:'02_원고.md',meta:'manifest.json',bodyReview:'03_검수_본문.md',imageReview:'03_검수_이미지.md'};
function layoutFiles() {
  return value('channel')==='culture' ? {source:selected+'/미리보기.html',copy:selected+'/편집시안.html'} : {source:selected,copy:selected.replace(/\.html$/i,'.편집시안.html')};
}
function assetPath(page, attr) {
  if (!attr || /^\w+:|^\/\//.test(attr)) return null;
  let path;try {path=decodeURIComponent(new URL(attr,'https://private.invalid/'+segment(page)).pathname).slice(1);}catch{return null;}
  const scope=value('channel')==='culture'?'cml/':'medical/';
  return path.startsWith(scope) && !path.includes('\\') && !path.includes('\0') ? path : null;
}
async function inlinePrivate(html,page) {
  const template=document.createElement('template');
  template.innerHTML=html;
  for (const s of template.content.querySelectorAll('script,iframe,object,embed,base')) s.remove();
  for (const link of template.content.querySelectorAll('link')) {
    const path=assetPath(page,link.getAttribute('href'));
    if (link.rel==='stylesheet' && path && /\.css$/i.test(path)) {
      const style=document.createElement('style');
      style.textContent=decode(await content(await getFile(path)));
      link.replaceWith(style);
    } else link.remove();
  }
  const images=Array.from(template.content.querySelectorAll('img'));
  const known=new Map();
  for (const img of images) {
    img.removeAttribute('srcset');
    const uri=img.getAttribute('src') || '';
    if (/^data:image\/(?:png|jpeg|webp|gif);base64,/i.test(uri)) continue;
    const path=assetPath(page,uri), ext=path?.match(/\.(png|jpeg|jpg|webp|gif)$/i)?.[1].toLowerCase();
    if (!ext) { img.removeAttribute('src');continue; }
    if (!known.has(path)) known.set(path,'data:image/'+(ext==='jpg'?'jpeg':ext)+';base64,' + await content(await getFile(path)));
    img.setAttribute('src',known.get(path));
  }
  // The editor will retain only safe root attributes, including the medical layout class.
  const rootTag = html.match(/<html\b[^>]*>/i)?.[0] || '<html lang="ko">';
  const bodyTag = html.match(/<body\b[^>]*>/i)?.[0] || '<body>';
  return '<!doctype html>'+rootTag+'<head><meta charset="utf-8"></head>'+bodyTag+template.innerHTML+'</body></html>';
}
async function loadEditor() {
  dropEditor();mode=value('kind');siteLinks();
  const layout=layoutFiles();
  const path=mode==='visual' ? layout.copy : mode==='source' ? selected : selected+'/'+names[mode];
  let entry, from=path, isFallback=false;
  try { entry=await getFile(path); }
  catch(err) {
    if (mode!=='visual' || !(err instanceof ApiError) || err.code!==404) throw err;
    from=layout.source;isFallback=true;entry=await getFile(from);
  }
  const text=decode(await content(entry));
  el('file-path').textContent=mode==='visual' ? '열람: '+from+' · 지면 저장: '+path : path;
  if (mode==='visual') {
    if (!window.ManuscriptEditor) throw Error('지면 편집기를 불러올 수 없습니다. 페이지를 다시 열어 주세요.');
    const html=await inlinePrivate(text,from);
    el('visual-editor').hidden=false;
    visual=window.ManuscriptEditor.mount(el('visual-editor'),{html,title:entry.name,filename:path.split('/').pop(),onSave:saveLayout});
  } else {
    const meta=mode==='meta'?JSON.parse(text):null;
    el('title-label').hidden=!meta;el('summary-label').hidden=!meta;el('body-label').hidden=!!meta;
    if (meta) {el('title-field').value=meta.title;el('summary-field').value=meta.summary||'';}
    else el('draft').value=text;
    el('text-editor').hidden=false;
    current={meta};
  }
  current={...current,path,sha:isFallback?null:entry.sha,isFallback,text};
  siteLinks();status(mode==='visual'?'지면 변경과 HTML 내려받기는 편집 시안입니다. 발행 승인과 조립 절차는 ‘조립·승인 안내’에서 확인하세요.':'GitHub의 현재 버전을 열었습니다.');
}
function editorText() {
  if (mode!=='meta') return value('draft');
  if (!value('title-field').trim()) throw Error('글 제목을 입력하세요.');
  return JSON.stringify({...current.meta,title:value('title-field'),summary:value('summary-field')},null,2)+'\n';
}
async function putText(text) {
  if (!connection?.token || !current) throw Error('비공개 저장소에 다시 연결하세요.');
  const old=current;
  const body={branch:connection.branch,message:'[재필 전광판] '+old.path.split('/').pop()+' 수정',content:encode(text)};
  if (old.sha) body.sha=old.sha;
  const saved=await api('/contents/'+segment(old.path),{method:'PUT',body:JSON.stringify(body)});
  const sha=saved.content?.sha;
  if (!sha) throw Error('GitHub가 저장 버전을 반환하지 않았습니다. 변경 이력을 확인하세요.');
  old.sha=sha;old.text=text;old.isFallback=false;
  if (mode==='meta') old.meta=JSON.parse(text);
  siteLinks();
  const latest=await getFile(old.path);
  if (latest.sha!==sha) throw Error('저장은 접수되었지만 다른 버전이 이어졌습니다. 변경 이력을 확인하세요.');
  status('GitHub에 저장했고 같은 파일 버전을 다시 확인했습니다. '+sha.slice(0,8));
}
async function saveLayout(html) {
  if (busy) throw Error('다른 작업이 끝나면 저장하세요.');
  setBusy(true);
  try { await putText(html); } catch(err) {status(err.message);throw err;} finally {setBusy(false);}
}
function downloadText() {
  const text=editorText(), blob=new Blob([text],{type:mode==='meta'?'application/json':'text/plain;charset=utf-8'});
  const a=document.createElement('a');a.download=current.path.split('/').pop();a.href=URL.createObjectURL(blob);a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
let lastChannel='culture';
el('connection').addEventListener('submit',e=>{e.preventDefault();task(()=>connect(true));});
el('web').onclick=()=>task(()=>connect(false));
el('disconnect').onclick=()=>{if(discard()){reset();lastChannel='culture';status('연결을 해제했습니다.');}};
el('channel').onchange=()=>{if(!discard()){el('channel').value=lastChannel;return;}lastChannel=value('channel');task(listStories);};
el('story').onchange=()=>{if(!discard()){el('story').value=selected;return;}task(chooseStory);};
el('kind').onchange=()=>{if(!discard()){el('kind').value=mode;return;}task(loadEditor);};
el('copy').onclick=()=>task(async()=>{
  try { await navigator.clipboard.writeText(editorText());status('클립보드에 복사했습니다.'); }
  catch {
    if (mode==='meta') {status('복사 권한을 확인하거나 파일을 내려받아 주세요.');return;}
    el('draft').focus();el('draft').select();status('내용을 선택했습니다. 복사 단축키를 누르세요.');
  }
});
el('save').onclick=()=>task(()=>putText(editorText()));el('download').onclick=()=>task(downloadText);
window.addEventListener('beforeunload',e=>{if(dirty()){e.preventDefault();e.returnValue='';}});
window.addEventListener('pagehide',e=>{if(e.persisted) reset();});
restoreConnection();
if(location.hash.startsWith('#repo=')) {
  const config=new URLSearchParams(location.hash.slice(1));
  const repo = config.get('repo') || '', branch = config.get('branch') || '';
  if (repo !== value('repo') || branch !== value('branch')) el('remember').checked=false;
  el('repo').value=repo;el('branch').value=branch;
  history.replaceState(null,'',location.pathname+location.search);
}
