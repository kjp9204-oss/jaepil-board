/* Private manuscript content stays in this editor until an explicit save or download. */
(() => {
  'use strict';
  const allowedTags = new Set(('a abbr address article aside b blockquote br caption cite code col colgroup dd del details div dl dt em figure figcaption footer h1 h2 h3 h4 h5 h6 header hr i img ins kbd li main mark nav ol p pre q s section small span strong sub summary sup table tbody td th thead tfoot time tr u ul wbr').split(' '));
  const allowedAttributes = new Set('class id style title lang dir role aria-label aria-labelledby aria-describedby width height colspan rowspan scope datetime start alt'.split(' '));
  const raster = /^data:image\/(?:png|jpeg|webp|gif|avif);base64,[a-z0-9+/=\s]+$/i;
  const policy = "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data:; frame-src 'none'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";
  const baseStyle = 'html{color-scheme:light}body{margin:0 auto;max-width:68rem;padding:clamp(1rem,4vw,3rem);overflow-wrap:anywhere}img{max-width:100%;height:auto}table{max-width:100%}';
  const fonts = { '기본':'', '고딕':'"Malgun Gothic", "Apple SD Gothic Neo", system-ui, sans-serif', '명조':'Batang, "AppleMyungjo", Georgia, serif' };
  const escape = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
  function rootAttributes(input, name) {
    const match=input.match(new RegExp('<'+name+'\\b((?:[^>"\\x27]|"[^"]*"|\\x27[^\\x27]*\\x27)*)>', 'i'));
    if(!match)return '';
    const temp=document.createElement('template');
    temp.innerHTML='<div '+match[1]+'></div>';
    const el=temp.content.firstElementChild;
    return el ? [...el.attributes].filter(a=>['class','style','dir','data-preview-brand'].includes(a.name)).map(a=>' '+a.name+'="'+escape(a.value)+'"').join('') : '';
  }
  function page(title, body, styles, bodyAttrs='', htmlAttrs='') {
    return '<!doctype html><html lang="ko"'+htmlAttrs+'><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="'+escape(policy)+'"><title>'+escape(title)+'</title><style>'+baseStyle+'</style>'+styles+'</head><body'+bodyAttrs+'>'+body+'</body></html>';
  }
  function clean(input, fallback) {
    // Template fragments are inert even when the input contains external images or frames.
    const template = document.createElement('template');
    template.innerHTML = input;
    const root = template.content;
    const title = root.querySelector('title')?.textContent || fallback;
    root.querySelectorAll('script,iframe,frame,object,embed,template,svg,math,form,button,input,textarea,select,link,base,meta,title,noscript,[data-cml-editor-ui],[data-manuscript-ui]').forEach(node=>node.remove());
    const styles = Array.from(root.querySelectorAll('style'), node=>{
      const css=node.textContent;
      node.remove();
      return css === baseStyle ? '' : '<style>'+css.replace(/<\/style/gi,'<\\/style')+'</style>';
    }).join('');
    for (const el of [...root.querySelectorAll('*')]) {
      const tag=el.localName;
      if (!allowedTags.has(tag)) {el.replaceWith(...el.childNodes); continue;}
      for (const attr of [...el.attributes]) {
        const n=attr.name, value=attr.value.trim();
        const link = tag==='a' && n==='href' && /^(?:#|https?:\/\/|mailto:)/i.test(value);
        const img = tag==='img' && n==='src' && raster.test(value);
        if (!allowedAttributes.has(n) && !link && !img) el.removeAttribute(n);
      }
      if (tag==='a') el.setAttribute('rel','noreferrer noopener');
    }
    return page(title,template.innerHTML,styles,rootAttributes(input,'body'),rootAttributes(input,'html'));
  }
  function download(blob,name) {
    const anchor=document.createElement('a'), url=URL.createObjectURL(blob);
    anchor.href=url; anchor.download=name; document.body.append(anchor);anchor.click();anchor.remove();
    setTimeout(()=>URL.revokeObjectURL(url),3000);
  }
  function element(tag,text) {
    const node=document.createElement(tag);
    if(text!=null)node.textContent=text;
    return node;
  }
  function control(group,label,tag,values) {
    const wrapper=element('label',label+' '), input=element(tag);
    input.setAttribute('aria-label',label);
    if(values)for(const value of values)input.add(new Option(value,value));
    wrapper.append(input);group.append(wrapper);return input;
  }
  function button(group,label,handler) {
    const node=element('button',label);node.type='button';node.onclick=handler;group.append(node);return node;
  }
  function mount(container,options) {
    const {html,title='원고',filename='원고.html',onSave}=options;
    const layout=element('section');
    const toolbar=element('div'), frame=element('iframe'), status=element('p');
    frame.setAttribute('sandbox','allow-same-origin');
    frame.referrerPolicy='no-referrer';frame.title='원고 직접 편집';
    frame.style.cssText='width:100%;height:65vh;min-height:22rem;border:1px solid #bbb;background:white;margin-top:10px';
    status.setAttribute('role','status');
    layout.setAttribute('aria-label','원고 편집');layout.append(toolbar,status,frame);
    const cleanHTML=clean(String(html),title);
    let doc=null, destroyed=false, pendingPhotos=0, saving=false, dirty=false, revision=0;
    let originalStyles='', htmlAttrs='', bodyAttrs='';
    const actions=[];
    const mark=()=>{dirty=true;revision++;status.textContent='수정한 원고';};
    
    function group(name,open=false){
      const details=element('details');details.open=open;
      details.append(element('summary',name));const bar=element('div');
      bar.style.cssText='display:flex;gap:8px 14px;flex-wrap:wrap;align-items:center;padding:8px 0';details.append(bar);
      toolbar.append(details);return bar;
    }
    const textBar=group('글꼴과 크기',true), photoBar=group('사진과 설명'), coverBar=group('썸네일 만들기');
    const textScope=control(textBar,'적용 위치','select',['본문','제목·소제목']);
    const family=control(textBar,'글꼴','select',Object.keys(fonts));
    const size=control(textBar,'글자 크기','select',['기본','14px','16px','18px','20px','24px','28px','32px','40px']);
    function textTargets(){
      if(textScope.value==='제목·소제목')return [...doc.querySelectorAll('h1,h2,h3,h4')];
      const blocks=[...doc.querySelectorAll('article p,article li,article blockquote,main>p,td,th')];
      return blocks.length ? blocks : [doc.body];
    }
    family.onchange=()=>{if(!doc)return;for(const el of textTargets())el.style.fontFamily=fonts[family.value];mark();};
    size.onchange=()=>{if(!doc)return;for(const el of textTargets())el.style.fontSize=size.value==='기본'?'':size.value;mark();};
    textScope.onchange=()=>{family.selectedIndex=0;size.selectedIndex=0;};
    const photo=control(photoBar,'대상 사진','select');
    const file=control(photoBar,'사진 교체','input');file.type='file';file.accept='image/png,image/jpeg,image/webp,image/gif,image/avif';
    const alt=control(photoBar,'대체 텍스트','input'), caption=control(photoBar,'사진 설명','input');
    const ai=control(photoBar,'AI 생성 이미지','input');ai.type='checkbox';
    const source=control(coverBar,'썸네일 원본','select');
    const headline=control(coverBar,'썸네일 제목','input');headline.maxLength=100;
    const credit=control(coverBar,'출처·이용조건','input');credit.maxLength=250;
    const accent=control(coverBar,'포인트 색','input');accent.type='color';accent.value='#e7b467';
    const thumbFont=control(coverBar,'썸네일 글꼴','select',['고딕','명조']);
    const preview=element('canvas');preview.width=preview.height=1080;preview.style.cssText='max-width:210px;width:100%;height:auto';
    preview.setAttribute('aria-label','썸네일 미리보기'); coverBar.append(preview);
    const fileBase=String(filename).replace(/[\\/:*?"<>|\u0000-\u001f]/g,'_').replace(/\.html?$/i,'') || '원고';
    const figures=()=>doc ? [...doc.querySelectorAll('img')] : [];
    const imageAt=select=>figures()[Number(select.value)];
    const captionFor=(img,create)=>{
      let figure=img?.closest('figure');
      if(!figure&&create&&img){figure=doc.createElement('figure');img.replaceWith(figure);figure.append(img);}
      if(!figure)return null;
      let cap=figure.querySelector('figcaption');
      if(!cap&&create){cap=doc.createElement('figcaption');figure.append(cap);}
      return cap;
    };
    function syncPhoto(){
      const img=imageAt(photo), cap=captionFor(img,false);
      alt.value=img?.alt || '';
      if(cap){const c=cap.cloneNode(true);c.querySelectorAll('small').forEach(x=>x.remove());caption.value=c.textContent.trim();}
      else caption.value='';
      ai.checked=!!cap?.querySelector('small');
      file.disabled=alt.disabled=caption.disabled=ai.disabled=!img;
    }
    function populatePhotos(){
      for(const select of [photo,source]){
        const previous=select.selectedIndex;select.replaceChildren();
        for(const [i,img] of figures().entries()) select.add(new Option((i===0?'대표 사진':'사진 '+(i+1))+(img.alt?' · '+img.alt:''),String(i)));
        select.selectedIndex=Math.max(0,Math.min(previous,select.length-1));
      }
      syncPhoto();
    }
    photo.onchange=syncPhoto;
    alt.oninput=()=>{const img=imageAt(photo);if(img){img.alt=alt.value;mark();}};
    function setCaption(){
      const cap=captionFor(imageAt(photo),true);if(!cap)return;
      const text=doc.createElement('span');text.textContent=caption.value;cap.replaceChildren(text);
      if(ai.checked){const small=doc.createElement('small');small.textContent='AI로 제작한 이미지입니다.';cap.append(' ',small);}
      mark();
    }
    caption.oninput=ai.onchange=setCaption;
    function updateActions(){for(const action of actions)action.disabled=!doc || !!pendingPhotos || saving;}
    file.onchange=async()=>{
      const img=imageAt(photo), upload=file.files[0];if(!img||!upload)return;
      pendingPhotos++;updateActions();
      try{
        if(!/^image\/(?:png|jpeg|webp|gif|avif)$/i.test(upload.type))throw Error('지원되는 이미지 파일을 선택하세요.');
        const data=await new Promise((ok,fail)=>{const reader=new FileReader();reader.onerror=()=>fail(Error('사진을 읽을 수 없습니다.'));reader.onload=()=>ok(reader.result);reader.readAsDataURL(upload);});
        if(!raster.test(data))throw Error('사진 형식을 확인하세요.');
        const test=new Image();test.src=data;await test.decode();
        if(destroyed)return;
        img.src=data;mark();drawThumb();
      }catch(e){status.textContent=e.message;}finally{pendingPhotos--;file.value='';updateActions();}
    };
    const addPhoto=button(photoBar,'사진 자리 추가',()=>{
      if(!doc)return;
      const figure=doc.createElement('figure'), img=doc.createElement('img');
      figure.append(img);(doc.querySelector('article,main') || doc.body).append(figure);
      populatePhotos();photo.selectedIndex=photo.length-1;syncPhoto();mark();
    });
    let thumbRevision=0;
    function drawThumb(){
      const ticket=++thumbRevision;
      return (async()=>{
        const ctx=preview.getContext('2d'), image=imageAt(source), selected=image?.getAttribute('src');
        let decoded;
        if(selected){decoded=new Image();decoded.src=selected;try{await decoded.decode();}catch{decoded=null;}}
        if(ticket!==thumbRevision||destroyed)return;
        ctx.fillStyle='#181a1c';ctx.fillRect(0,0,1080,1080);
        if(decoded){
          const ratio=Math.max(1080/decoded.naturalWidth,650/decoded.naturalHeight);
          const w=1080/ratio,h=650/ratio;
          ctx.drawImage(decoded,(decoded.naturalWidth-w)/2,(decoded.naturalHeight-h)/2,w,h,0,0,1080,650);
        }
        ctx.fillStyle=accent.value;ctx.fillRect(56,694,145,7);
        ctx.fillStyle='#fafafa';const words=headline.value.trim()||'제목';let fs=68,lines;
        do{
          ctx.font='700 '+fs+'px '+fonts[thumbFont.value]; lines=[''];
          for(const c of words){let i=lines.length-1;if(lines[i] && ctx.measureText(lines[i]+c).width>964)lines.push(c);else lines[i]+=c;}
          if(lines.length*fs*1.18<240 || fs<=26)break;fs-=4;
        }while(true);
        lines.forEach((line,i)=>ctx.fillText(line,56,785+i*fs*1.18,964));
        ctx.fillStyle=accent.value;ctx.font='22px system-ui';ctx.fillText(credit.value,56,1045,964);
      })();

    }
    [headline,credit,accent,thumbFont,source].forEach(el=>el.addEventListener('input',drawThumb));
    async function makeThumb(){
      await drawThumb();
      const blob=await new Promise(ok=>preview.toBlob(ok,'image/png'));
      if(!blob)throw Error('썸네일 저장에 실패했습니다.');return blob;
    }
    button(coverBar,'썸네일 PNG 저장',async()=>{try{download(await makeThumb(),fileBase+'_썸네일.png');}catch(e){status.textContent=e.message;}});
    button(coverBar,'대표 사진에 적용',async()=>{
      if(!doc)return;await drawThumb();
      if(!figures().length)addPhoto.click();
      const cover=figures()[0];cover.src=preview.toDataURL('image/png');cover.alt=headline.value;populatePhotos();mark();
    });
    const foot=element('div');foot.style.cssText='display:flex;gap:10px;flex-wrap:wrap;margin-top:12px';toolbar.append(foot);
    function exportHTML(){
      if(!doc || pendingPhotos)throw Error('원고와 사진을 여는 중입니다.');
      const copy=doc.body.cloneNode(true);
      for(const el of copy.querySelectorAll('[contenteditable]')){el.removeAttribute('contenteditable');el.removeAttribute('spellcheck');}
      const paperTitle=copy.querySelector('h1')?.textContent?.trim() || doc.title || title;
      if ([...copy.querySelectorAll('img')].some(img=>!raster.test(img.getAttribute('src') || '')))throw Error('누락된 사진을 교체한 뒤 저장하세요.');
      return clean(page(paperTitle,copy.innerHTML,originalStyles,bodyAttrs,htmlAttrs),paperTitle);
    }
    actions.push(button(foot,'편집 시안 HTML 내려받기',()=>{try{download(new Blob([exportHTML()],{type:'text/html;charset=utf-8'}),fileBase+'.html');}catch(e){status.textContent=e.message;}}));
    if(typeof onSave==='function')actions.push(button(foot,'GitHub에 저장',async()=>{
      saving=true;updateActions();const snapshot=revision;
      try{await onSave(exportHTML());if(revision===snapshot){dirty=false;status.textContent='GitHub에 저장했습니다.';}else status.textContent='이전 판을 저장했습니다. 이후 수정한 내용이 있습니다.';}
      catch(e){status.textContent='저장 실패 · '+(e?.message||'다시 시도하세요.');}
      finally{saving=false;updateActions();}
    }));
    frame.addEventListener('load',()=>{
      const d=frame.contentDocument;if(!d?.querySelector('meta[http-equiv="Content-Security-Policy"]'))return;
      doc=d;
      bodyAttrs=rootAttributes(cleanHTML,'body');htmlAttrs=rootAttributes(cleanHTML,'html');
      originalStyles=Array.from(d.head.querySelectorAll('style')).filter(n=>n.textContent!==baseStyle).map(n=>n.outerHTML).join('');
      const targets=d.querySelectorAll('h1,h2,h3,h4,h5,h6,p,li,td,th,blockquote,figcaption,summary,article,header');
      targets.forEach(el=>{if(!el.querySelector('h1,h2,h3,h4,p,li,table,figure,blockquote,nav,a[href]') || /^(P|LI|TD|TH|BLOCKQUOTE|FIGCAPTION|H[1-6])$/.test(el.tagName)){el.setAttribute('contenteditable','true');el.spellcheck=false;}});
      d.addEventListener('input',mark);
      d.addEventListener('click',e=>{if(e.target.closest('a'))e.preventDefault();},true);
      d.addEventListener('drop',e=>e.preventDefault());
      d.addEventListener('paste',e=>{
        e.preventDefault();
        const selection=d.getSelection();if(!selection?.rangeCount || !e.target.isContentEditable)return;
        const range=selection.getRangeAt(0);range.deleteContents();
        const text=d.createTextNode(e.clipboardData.getData('text/plain'));range.insertNode(text);
        range.setStartAfter(text);range.collapse(true);selection.removeAllRanges();selection.addRange(range);mark();
      });
      headline.value=d.querySelector('h1')?.textContent?.trim() || d.title || title;
      populatePhotos();drawThumb();updateActions();
      status.textContent=figures().some(img=>!img.getAttribute('src'))?'불러오지 못한 사진을 교체한 뒤 저장하세요.':'원고 안의 제목이나 문단을 눌러 수정하세요.';
    });
    updateActions(); frame.srcdoc=cleanHTML;container.replaceChildren(layout);
    return { exportHTML, get dirty(){return dirty;}, destroy(){destroyed=true;layout.remove();doc=null;} };
  }
  window.ManuscriptEditor=Object.freeze({mount});
})();