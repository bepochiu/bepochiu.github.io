(() => {
  'use strict';
  const $=s=>document.querySelector(s);
  const main=$('#app'), stage=$('#stage'), cv=$('#fx'), ctx=cv.getContext('2d');
  const heroWrap=$('#hero-wrap'), hero=$('#hero'), shadow=$('#shadow');
  const sceneEl=$('#scene'), arrivalEl=$('#arrival');
  const modalBg=$('#modal-backdrop'), modalMsg=$('#modal-msg'), modalYes=$('#modal-yes'), modalNo=$('#modal-no');
  const music=window.music||{unlock(){},toggle(){},scene(){},fx(){},prime(){},say(){},muted:true};
  const reduced=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const slow=!reduced;
  const STORAGE_KEY='mint2027.private.v1';

  // Prevent iOS Safari double-tap zoom while allowing normal scroll inside #scroll and #item
  let lastTouchEnd=0;
  document.addEventListener('touchend',e=>{
    const now=Date.now();
    if(now-lastTouchEnd<300 && !e.target.closest('#scroll,#item')) e.preventDefault();
    lastTouchEnd=now;
  },{passive:false});

  function assetUrl(name){
    return (window.__INLINE_ASSETS__&&window.__INLINE_ASSETS__[name]) || ('assets/'+name);
  }

  // Image preloader with img.decode() so nothing ever pops in
  const imgCache=new Map(), imgPending=new Map();
  function loadImage(file){
    if(imgCache.has(file)) return Promise.resolve(imgCache.get(file));
    if(imgPending.has(file)) return imgPending.get(file);
    const p=new Promise(resolve=>{
      const im=new Image();
      const finish=()=>{imgCache.set(file,im);imgPending.delete(file);resolve(im);};
      im.onload=()=>{
        if(typeof im.decode==='function') im.decode().then(finish, finish);
        else finish();
      };
      im.onerror=()=>{imgPending.delete(file);resolve(null);};
      im.src=assetUrl(file);
    });
    imgPending.set(file,p);
    return p;
  }
  const prepare=files=>Promise.all(files.map(loadImage));

  // Scene coordinates: [starX%, starY%] & Mint ground placement [roadY%, centerX%, charHeight%]
  const spots=[
    [70, 29], // 0: Snowy Cottage
    [32, 34], // 1: Enchanted Forest
    [66, 36], // 2: Waterfall Valley (hold)
    [36, 28], // 3: Seaside Town
    [28, 50], // 4: Asian Food Street (find hidden star)
    [28, 34], // 5: Modern City (drag down)
    [54, 27], // 6: Starlight Rooftop (special 7th star)
  ];
  const roads=[
    [89, 30, 33], // 0: Snowy Cottage
    [88, 34, 33], // 1: Enchanted Forest
    [89, 32, 32], // 2: Waterfall Valley
    [88, 30, 32], // 3: Seaside Town
    [89, 32, 33], // 4: Asian Food Street
    [89, 30, 32], // 5: Modern City
    [89, 28, 33], // 6: Starlight Rooftop
  ];
  const footSounds=['step','dirt','deck','paving','paving','paving','deck'];

  let n=0, state='loading', epoch=0, rope=null, particles=[], modalOpen=false;
  let closeLetter=()=>{}, finishEntrance=null;

  function starImg(cls='gem'){return '<img class="'+cls+'" src="'+assetUrl('star.webp')+'" draggable="false" alt="">';}
  function bepoImg(){return '<img class="bepo" src="'+assetUrl('bepo.webp')+'" draggable="false" alt="Bepo">';}
  function paras(arr){return arr.map(x=>'<p>'+x+'</p>').join('');}
  function setPose(name){hero.src=assetUrl('mint-'+name+'.webp');}
  function setGround(i){
    const [y,x,h]=roads[i];
    main.style.setProperty('--road',y+'%');
    main.style.setProperty('--center',x+'%');
    main.style.setProperty('--char-h',h+'%');
  }
  function setSceneBg(el,i){
    el.style.backgroundImage='url("'+assetUrl('b'+i+'.webp')+'")';
  }
  function save(s){
    try{localStorage.setItem(STORAGE_KEY,JSON.stringify([s,n]));}catch{}
  }

  // Unified gameplay clock (pauses when modal open or tab hidden)
  function tween(ms,frame,end,real=false){
    const token=epoch;
    let t=0,last=performance.now();
    function tick(now){
      if(token!==epoch)return;
      if(!modalOpen&&!document.hidden){
        t+=Math.min(real||!slow?Infinity:80,Math.max(0,now-last));
      }
      last=now;
      const p=Math.min(1,t/(slow||real?ms:45));
      frame(p*p*(3-2*p),p);
      if(p<1) requestAnimationFrame(tick);
      else if(end) end();
    }
    requestAnimationFrame(tick);
  }
  const wait=(ms,f,real)=>tween(ms,()=>{},f,real);

  // Modal confirm for restart
  function openRestart(){
    modalOpen=true;
    modalMsg.textContent=T.restart.confirm;
    modalYes.textContent=T.restart.yes;
    modalNo.textContent=T.restart.cancel;
    modalBg.hidden=false;
    modalYes.onclick=()=>{
      modalBg.hidden=true;modalOpen=false;
      n=0;show('intro');
    };
    modalNo.onclick=()=>{
      modalBg.hidden=true;modalOpen=false;
    };
  }
  $('#reset').onclick=openRestart;

  function syncSoundBtn(){
    const b=$('#sound');
    b.textContent=music.muted?'♬ ×':'♫';
    b.setAttribute('aria-pressed',String(!music.muted));
  }
  syncSoundBtn();
  $('#sound').onclick=()=>{music.toggle();syncSoundBtn();};

  function act(id,fn){
    const el=$('#'+id);
    if(!el)return;
    el.onclick=()=>{
      if(modalOpen)return;
      if(state!=='extra'&&finishEntrance) finishEntrance();
      epoch++;
      state='busy';
      el.onclick=null;
      music.unlock();
      fn();
    };
  }

  function meterHtml(){
    const slots=Array.from({length:7},(_,i)=>'<span class="slot">'+(i<n?starImg(''):'<i></i>')+'</span>').join('');
    return '<div id="meter"><div class="slots">'+slots+'</div><b>'+n+' / 7</b></div>';
  }

  // Subtle idle expression shift on Mint
  function startIdleCycle(){
    if(!slow)return;
    wait(3200,()=>{
      if(state!=='ready')return;
      setPose('idle');
      wait(1800,()=>{
        if(state!=='ready')return;
        setPose('look');
        startIdleCycle();
      });
    });
  }

  function enter(s){
    finishEntrance=null;
    if(!slow||typeof gsap==='undefined')return;
    const tl=gsap.timeline({paused:true,defaults:{ease:'power3.out'}});
    switch(s){
      case 'loading':
        tl.from('#splash-star',{y:-16,opacity:0,duration:0.85})
          .from('.splash h1',{y:12,opacity:0,duration:0.75},0.25)
          .from('.splash b',{opacity:0,duration:0.7},0.55)
          .from('.prog-wrap',{opacity:0,duration:0.55},0.75);
        break;
      case 'intro':
        tl.fromTo('#env',{x:-24,y:-240,rotation:-14,opacity:0},{x:0,y:0,rotation:-4,opacity:1,duration:1.35,ease:'power2.out'})
          .from('.intro-head',{y:10,opacity:0,duration:0.6},0.35)
          .from('.hint',{opacity:0,y:8,duration:0.5},1.05);
        break;
      case 'letter':
        tl.from('.invite',{y:24,opacity:0,duration:0.55})
          .from('.invite p,.invite .sign,.invite .cta-row',{y:6,opacity:0,stagger:0.06,duration:0.4},0.16);
        break;
      case 'ready':
        tl.fromTo('#target',{y:-14,opacity:0},{y:0,opacity:1,duration:n===6?0.75:0.48,clearProps:'opacity,y'})
          .fromTo('.hint',{opacity:0,y:6},{opacity:1,y:0,duration:0.36,clearProps:'opacity,y'},0.18);
        break;
      case 'wish':
        tl.from('#card',{scale:0.9,opacity:0,y:12,duration:n===6?0.6:0.4})
          .from('#card em',{opacity:0,y:6,duration:0.45},0.15)
          .from('.hint',{opacity:0,duration:0.38},0.45);
        break;
      case 'gift':
        tl.fromTo('#chest',{y:-22,opacity:0},{y:0,opacity:1,duration:0.48,clearProps:'opacity,y'})
          .fromTo('.hint',{opacity:0},{opacity:1,duration:0.34,clearProps:'opacity'},0.28);
        break;
      case 'greeting':
        tl.from('#scroll',{y:20,opacity:0,duration:0.75});
        break;
      case 'bonus':
        document.querySelectorAll('#item [data-delay]').forEach(el=>{
          tl.fromTo(el,{opacity:0,y:8},{opacity:1,y:0,duration:0.36,clearProps:'opacity,transform'},parseFloat(el.dataset.delay||'0'));
        });
        break;
      default:return;
    }
    const settle=()=>{tl.progress(1);tl.kill();finishEntrance=null;};
    finishEntrance=settle;
    tween(tl.duration()*1000,(_,u)=>tl.progress(u),settle,true);
  }

  function starControl(){
    const el=$('#target'), label=$('.hint'), i=n;
    const prompts={2:'แตะดาวค้างไว้',4:'ดาวซ่อนอยู่ไหนนะ?',5:'ลากดาวลงมา'};
    if(prompts[i]) label.textContent=el.ariaLabel=prompts[i];
    act('target',capture);
    if(!prompts[i]) return;

    let pid=null,start=0,sy=0,assist=false,raf=0;
    function clear(){
      cancelAnimationFrame(raf);pid=null;
      el.style.setProperty('--charge','0');
      el.style.transform='translate3d(-50%,-50%,0)';
    }
    function take(){
      if(state!=='ready'||!el.isConnected||modalOpen)return;
      clear();el.click();
    }
    wait(2600,()=>{if(el.isConnected)el.classList.add('guide');},true);
    wait(4800,()=>{assist=true;if(label.isConnected)label.textContent=el.ariaLabel=T.hints.catch;},true);
    if(i===4) return; // Hidden star is tap-to-collect

    const submit=el.onclick;
    el.onclick=e=>{
      if(e.detail===0||assist||el.dataset.retry){clear();submit();return;}
      el.dataset.retry='1';
      el.classList.add('guide');
      label.textContent=T.hints.catch;
    };
    el.oncontextmenu=e=>e.preventDefault();
    el.onpointerdown=e=>{
      if(pid!==null||state!=='ready'||e.isPrimary===false||e.button!==0)return;
      music.unlock();pid=e.pointerId;sy=e.clientY;start=performance.now();
      try{el.setPointerCapture(pid);}catch{}
      if(i===2){
        function charge(now){
          if(!el.isConnected||state!=='ready'||modalOpen||document.hidden)return clear();
          const p=Math.min(1,(now-start)/460);
          el.style.setProperty('--charge',String(p));
          if(p>=1) take(); else raf=requestAnimationFrame(charge);
        }
        raf=requestAnimationFrame(charge);
      }
    };
    el.onpointermove=e=>{
      if(e.pointerId!==pid||i!==5)return;
      const dy=Math.max(0,Math.min(54,e.clientY-sy));
      el.style.setProperty('--charge',String(Math.min(1,dy/36)));
      el.style.transform='translate3d(-50%,calc(-50% + '+dy+'px),0)';
      if(dy>=36) take();
    };
    el.onpointercancel=el.onlostpointercapture=el.onpointerup=e=>{
      if(e.pointerId!==pid)return;
      clear();
    };
  }

  function readLetter(revisit){
    const paper=$('#scroll'), more=$('#readMore'), token=epoch;
    let due=false;
    function check(){
      if(token!==epoch)return;
      const atEnd=paper.scrollHeight-paper.clientHeight-paper.scrollTop<6;
      if(more) more.hidden=atEnd;
      if(atEnd&&!due&&state==='greeting'&&!revisit){
        due=true;
        wait(560,()=>{
          due=false;
          if(paper.scrollHeight-paper.clientHeight-paper.scrollTop<6) triggerExtra();
        },true);
      }
    }
    const ro=typeof ResizeObserver!=='undefined'?new ResizeObserver(check):null;
    if(ro) ro.observe(paper);
    paper.addEventListener('scroll',check,{passive:true});
    closeLetter=()=>{if(ro)ro.disconnect();paper.removeEventListener('scroll',check);};
    if(revisit){
      act('returnEnd',()=>show('bonus',true));
    }
    check();
  }

  function show(s,revisit=false){
    closeLetter();
    main.classList.remove('ambush');
    main.style.setProperty('--lit','0');
    epoch++;
    state=s;
    rope=null;
    particles=[];
    ctx.clearRect(0,0,cv.width,cv.height);
    if(!revisit) save(s);

    const home=s==='intro'||s==='letter';
    const special=n===6;
    const loc=Math.min(6,n);

    main.dataset.land=String(loc);
    main.className=s+(special?' special':'');
    setGround(loc);
    setSceneBg(sceneEl,loc);
    arrivalEl.style.opacity='0';
    arrivalEl.style.transform='translate3d(0,0,0)';
    sceneEl.style.transform='';
    $('#reset').hidden=s==='bonus'||revisit;

    const showHero=['ready','wish','gift','extra'].includes(s);
    heroWrap.hidden=!showHero;
    heroWrap.classList.remove('walking');
    heroWrap.style.transform='translate3d(-50%,-96%,0)';
    heroWrap.style.opacity='1';
    shadow.hidden=!showHero||s==='extra';
    shadow.style.transform='translate3d(-50%,-50%,0)';
    setPose(s==='ready'?'look':s==='extra'?'surprise':'happy');

    music.scene(home?'intro':special?'special':n<7?'ready':s==='extra'?'greeting':s);

    const a=T.intro,l=T.letter,h=T.hints,g=T.greeting,b=T.bonus;
    switch(s){
      case 'intro':
        stage.innerHTML=
          '<div class="at intro-head" style="--y:22%"><h1>'+a.to+'</h1><p>'+a.notification+'</p></div>'+
          '<button id="env" type="button" class="at" style="--y:52%" aria-label="'+a.open+'"></button>'+
          '<div class="hint hint-bottom">'+a.open+'</div>';
        music.fx('flutter');
        wait(1250,()=>music.fx('land'));
        act('env',()=>{
          music.fx('open');
          $('#env').classList.add('open');
          wait(460,()=>show('letter'));
        });
        break;

      case 'letter':
        stage.innerHTML=
          '<div class="at paper invite" style="--y:52%">'+
            '<h1>'+l.title+'</h1>'+
            paras(l.lines)+
            '<div class="sign">'+g.signature+'</div>'+
            '<div class="cta-row"><button id="go" type="button" class="btn-primary">'+l.start+'</button></div>'+
          '</div>';
        act('go',()=>{music.fx('collect');show('ready');});
        break;

      case 'ready':
        stage.innerHTML=
          meterHtml()+
          '<button id="target" type="button" class="star-btn float" style="left:'+spots[n][0]+'%;top:'+spots[n][1]+'%" aria-label="'+h.catch+'">'+
            '<span class="charge-ring"></span>'+starImg('')+
          '</button>'+
          '<div class="hint hint-bottom">'+h.catch+'</div>';
        starControl();
        startIdleCycle();
        prepare(['mint-reach.webp','mint-happy.webp','mint-idle.webp', n<6?'b'+(n+1)+'.webp':'chest-closed.webp']);
        break;

      case 'wish':
        stage.innerHTML=
          meterHtml()+
          '<div id="veil" role="button" tabindex="0" class="veil">'+
            '<span id="card" class="paper">'+
              starImg('card-star')+
              (special?'<strong>'+T.special+'</strong>':'')+
              '<em>'+T.wishes[n]+'</em>'+
            '</span>'+
            '<span class="hint hint-bottom">'+h.dismiss+'</span>'+
          '</div>';
        prepare(n<6?['b'+(n+1)+'.webp','mint-walk1.webp','mint-walk2.webp']:['chest-closed.webp','chest-open.webp','mint-surprise.webp']);
        if(special){music.fx('special');burst(50,38,44,'#ffd980');}
        wait(special?700:420,()=>{const v=$('#veil');if(v){v.dataset.ready='1';act('veil',deposit);}},true);
        break;

      case 'gift':
        stage.innerHTML=
          meterHtml()+
          '<button id="chest" type="button" aria-label="'+h.gift+'">'+
            '<span class="chest-glow"></span>'+
            '<img id="chest-img" src="'+assetUrl('chest-closed.webp')+'" draggable="false" alt="">'+
          '</button>'+
          '<div class="hint hint-bottom">'+h.gift+'</div>';
        act('chest',openTreasure);
        break;

      case 'greeting':
      case 'extra':
        stage.innerHTML=
          '<div id="letter-shell">'+
            '<article id="scroll" class="paper" tabindex="0">'+
              '<h1>'+g.title+'</h1>'+
              paras(g.lines)+
              '<div class="sign">'+g.signature+'</div>'+
            '</article>'+
            '<div class="letter-footer">'+
              '<div id="readMore">เลื่อนลงเพื่ออ่านต่อ ↓</div>'+
              (revisit?'<button id="returnEnd" type="button" class="btn-primary">กลับไปดูของขวัญ</button>':'')+
            '</div>'+
          '</div>';
        loadImage('bepo.webp');
        music.prime();
        readLetter(revisit);
        if(s==='extra'){
          const sc=$('#scroll');
          sc.scrollTop=sc.scrollHeight;
          triggerExtra();
        }
        break;

      case 'bonus':
        music.prime();
        const delays=[0.95,0,1.08,1.20,1.34,1.48,1.62,1.76,1.92,2.10,2.28];
        stage.innerHTML=
          '<div id="item">'+
            '<div id="relic">'+
              '<small data-delay="'+delays[0]+'">'+b.label+'</small>'+
              '<button id="bobble" type="button" aria-label="'+b.model+'"><span>'+bepoImg()+'</span><i id="pow" aria-hidden="true">'+'<i>✦</i>'.repeat(6)+'</i></button>'+
              '<strong data-delay="'+delays[2]+'">'+b.title+'</strong>'+
              '<h1 data-delay="'+delays[3]+'">'+b.name+'</h1>'+
              '<span class="tap-cue" data-delay="'+delays[4]+'">'+b.model+'</span>'+
              b.rows.map(([k,v],idx)=>'<div class="row" data-delay="'+delays[5+idx]+'"><b>'+k+'</b><span>'+v+'</span></div>').join('')+
              '<p class="note" data-delay="'+delays[9]+'">'+b.note+'</p>'+
            '</div>'+
            '<div id="choices" data-delay="'+delays[10]+'">'+
              '<button id="reread" type="button" class="btn-plain">อ่านจดหมายอีกครั้ง</button>'+
              '<button id="again" type="button" class="btn-primary">'+b.replay+'</button>'+
            '</div>'+
          '</div>';
        $('#bobble').onclick=punchBepo;
        if(!revisit){
          ambushBepo();
          wait(1920,()=>music.fx('joke'),true);
          wait(2100,()=>music.fx('food'),true);
        }
        $('#again').disabled=$('#reread').disabled=true;
        wait(revisit?50:2550,()=>{
          if(!$('#again'))return;
          $('#again').disabled=$('#reread').disabled=false;
          act('again',()=>{n=0;show('intro');});
          act('reread',()=>show('greeting',true));
        },true);
        break;
    }
    if(!revisit) enter(s);
  }

  function capture(){
    const el=$('#target');
    const sx=spots[n][0], sy=spots[n][1], special=n===6;
    const hintEl=$('.hint');
    if(hintEl) hintEl.remove();
    el.classList.remove('float','guide');
    el.style.setProperty('--charge','0');
    setPose('reach');

    const dur=special?1850:1220;
    let castPlayed=false, catchPlayed=false, pullPlayed=false, flipPlayed=false;
    tween(dur,(_,u)=>{
      if(u>0.15&&!castPlayed){castPlayed=true;music.fx('cast');}
      if(u>0.46&&!catchPlayed){catchPlayed=true;music.fx('catch');burst(sx,sy,14,'#ffe8a3');}
      if(u>0.52&&!pullPlayed){pullPlayed=true;music.fx('pull');}
      if(u>0.88&&!flipPlayed){flipPlayed=true;music.fx('flip');setPose('happy');}

      const line=Math.min(1,Math.max(0,(u-0.14)/0.32));
      const pull=Math.min(1,Math.max(0,(u-0.50)/0.38));
      const easePull=pull*pull*(3-2*pull);
      const curX=sx+(50-sx)*easePull+Math.sin(easePull*Math.PI)*(sx>50?6:-5);
      const curY=sy+(48-sy)*easePull+3*Math.sin(2*Math.PI*easePull)*Math.sin(Math.PI*easePull);

      // Pure transform movement relative to initial left/top
      const dxPct=(curX-sx)*(main.clientWidth/100);
      const dyPct=(curY-sy)*(main.clientHeight/100);
      const sc=u<0.46?1+0.12*Math.sin(u/0.46*Math.PI):1-(u>0.86?(u-0.86)/0.14*0.7:0);
      const rot=u>0.86?(u-0.86)/0.14*88:0;
      el.style.transform='translate3d(calc(-50% + '+dxPct.toFixed(1)+'px),calc(-50% + '+dyPct.toFixed(1)+'px),0) scale('+sc.toFixed(3)+') rotateY('+rot.toFixed(1)+'deg)';

      if(u<0.88) rope=[curX,curY,line,easePull];
      else rope=null;
    },()=>{
      rope=null;
      show('wish');
    });
  }

  function deposit(){
    const card=$('#card'), veil=$('#veil');
    const slot=document.querySelectorAll('#meter .slot')[n];
    tween(300,t=>{
      card.style.transform='scale('+(1-0.68*t).toFixed(3)+') translate3d(0,'+(-24*t).toFixed(1)+'px,0)';
      card.style.opacity=String(1-t*t);
      veil.style.opacity=String(1-t);
    },()=>{
      setPose('look');
      veil.remove();
      const fly=document.createElement('div');
      fly.className='fly-star';
      fly.style.left='50%';fly.style.top='48%';
      fly.innerHTML=starImg('');
      stage.appendChild(fly);

      const mr=main.getBoundingClientRect();
      const sr=slot.getBoundingClientRect();
      const tx=sr.left+sr.width/2-mr.left-mr.width*0.5;
      const ty=sr.top+sr.height/2-mr.top-mr.height*0.48;

      tween(560,t=>{
        const arcX=tx*t+28*Math.sin(t*Math.PI);
        const arcY=ty*t-26*Math.sin(t*Math.PI);
        const sc=1-0.72*t;
        fly.style.transform='translate3d(calc(-50% + '+arcX.toFixed(1)+'px),calc(-50% + '+arcY.toFixed(1)+'px),0) scale('+sc.toFixed(3)+')';
      },()=>{
        n++;
        music.fx('collect');
        fly.remove();
        const m=$('#meter');
        if(m) m.outerHTML=meterHtml();
        if(n<7){
          save('ready');
          advance();
          return;
        }
        try{localStorage.setItem(STORAGE_KEY,JSON.stringify(['gift',7]));}catch{}
        wait(520,()=>advance());
      });
    });
  }

  function advance(){
    const token=epoch;
    const files=n===7?['chest-closed.webp','chest-open.webp','mint-surprise.webp']:['b'+n+'.webp','mint-walk1.webp','mint-walk2.webp'];
    prepare(files).then(()=>{
      if(token!==epoch)return;
      if(n<7) hike();
      else show('gift');
    });
  }

  // Calm Monument Valley architectural cross-glide + natural walking Mint (GPU transform/opacity only)
  function hike(){
    main.className='hiking';
    heroWrap.classList.add('walking');
    ctx.clearRect(0,0,cv.width,cv.height);

    setSceneBg(arrivalEl,n);
    arrivalEl.style.opacity='0';

    const dur=1350;
    const [y0,x0]=roads[n-1], [y1,x1]=roads[n];
    const W=main.clientWidth;
    let lastStep=-1;

    tween(dur,(_,u)=>{
      const blend=u*u*(3-2*u);
      const slide=W*0.08;
      sceneEl.style.transform='translate3d('+(-slide*blend).toFixed(1)+'px,0,0) scale(1.035)';
      arrivalEl.style.transform='translate3d('+(slide*(1-blend)).toFixed(1)+'px,0,0) scale(1.035)';
      arrivalEl.style.opacity=blend.toFixed(3);

      // Gentle stride + subtle vertical step bounce
      const stepPhase=u*4;
      const stepIdx=Math.floor(stepPhase);
      if(stepIdx>lastStep && stepIdx<4){
        lastStep=stepIdx;
        setPose(stepIdx%2===0?'walk1':'walk2');
        music.fx(footSounds[blend<0.5?n-1:n]);
      }
      const bounce=-Math.abs(Math.sin(stepPhase*Math.PI))*6;
      const dx=((x1-x0)*blend+3.5*Math.sin(u*Math.PI))*(W/100);
      heroWrap.style.transform='translate3d(calc(-50% + '+dx.toFixed(1)+'px),calc(-96% + '+bounce.toFixed(1)+'px),0)';
      shadow.style.transform='translate3d(calc(-50% + '+dx.toFixed(1)+'px),-50%,0) scale('+(1-Math.abs(bounce)*0.025).toFixed(3)+')';
    },()=>{
      heroWrap.classList.remove('walking');
      show('ready');
    });
  }

  function openTreasure(){
    const chest=$('#chest'), img=$('#chest-img'), glow=$('.chest-glow');
    const h=$('.hint'); if(h) h.remove();
    music.fx('chest');
    tween(320,(_,t)=>{
      const rot=Math.sin(t*Math.PI*3)*3.2*(1-t);
      chest.style.transform='translate3d(-50%,-50%,0) rotate('+rot.toFixed(2)+'deg)';
    },()=>{
      music.fx('latch');
      img.src=assetUrl('chest-open.webp');
      setPose('surprise');
      music.scene('greeting');
      tween(780,(_,u)=>{
        glow.style.opacity=String(Math.sin(u*Math.PI)*0.95);
        glow.style.transform='scale('+(0.8+u*0.65).toFixed(3)+')';
        main.style.setProperty('--lit',String(Math.sin(u*Math.PI)*0.85));
      },()=>{
        // 7 celebratory star sparks -> fireworks
        const sparks=Array.from({length:7},()=>{
          const d=document.createElement('div');
          d.className='fly-star';
          d.style.left='58%';d.style.top='70%';
          d.innerHTML=starImg('');
          stage.appendChild(d);
          return d;
        });
        const W=main.clientWidth, H=main.clientHeight;
        tween(1100,(_,u)=>{
          sparks.forEach((el,i)=>{
            const p=1-Math.pow(1-Math.max(0,Math.min(1,(u-i*0.045)/0.68)),1.65);
            const dx=((i-3)*11*p+4*Math.sin(5*p+i)*p*(1-p))*(W/100);
            const dy=(-(38+Math.sin(i*2)*9)*p)*(H/100);
            el.style.transform='translate3d(calc(-50% + '+dx.toFixed(1)+'px),calc(-50% + '+dy.toFixed(1)+'px),0) scale('+Math.min(1,p*4.5).toFixed(3)+')';
            if(p>=0.99&&!el.hidden){
              el.hidden=true;
              const bx=58+dx*100/W, by=70+dy*100/H;
              burst(bx,by,24,['#ffdf8b','#ff989b','#c8e9ff'][i%3]);
              music.fx('firework');
            }
          });
          const fade=String(Math.max(0,1-Math.pow(u,4)));
          chest.style.opacity=fade;
          heroWrap.style.opacity=fade;
        },()=>{
          main.style.setProperty('--lit','0');
          show('greeting');
          burst(22,12,22,'#ffdf99');
          burst(78,13,22,'#baddff');
        });
      });
    });
  }

  function triggerExtra(){
    if(state==='extra')return;
    state='extra';
    main.className='extra';
    save('extra');
    music.fx('catch');
    music.prime();
    loadImage('bepo.webp');
    if(!$('#extra')){
      stage.insertAdjacentHTML('beforeend',
        '<button id="extra" type="button" aria-label="'+T.hints.bonus+'">'+starImg('')+'</button>'+
        '<div class="hint hint-bottom" style="z-index:10">'+T.hints.bonus+'</div>'
      );
      act('extra',()=>show('bonus'));
    }
  }

  // Secret Bepo ambush (instant full-screen jump synced with hehe clip, 0.6s hold, spring shrink into card)
  function ambushBepo(){
    const button=$('#bobble'), portrait=$('#bobble span'), item=$('#item');
    item.scrollTop=0;
    button.disabled=true;
    main.classList.add('ambush');
    music.prime();
    music.say(false);

    const frame=main.getBoundingClientRect();
    const dest=portrait.getBoundingClientRect();
    const dx=frame.left+frame.width/2-dest.left-dest.width/2;
    const dy=frame.top+frame.height/2-dest.top-dest.height/2;
    const large=Math.max(frame.height*0.92,frame.width*1.32)/Math.max(1,dest.height);

    function pos(p){
      portrait.style.transform='translate3d('+(dx*p).toFixed(1)+'px,'+(dy*p).toFixed(1)+'px,0) scale('+(1+(large-1)*p).toFixed(3)+')';
    }
    pos(1);
    const ease=typeof gsap!=='undefined'?gsap.parseEase('power3.inOut'):t=>t*t*(3-2*t);
    tween(1380,(_,u)=>{
      const t=Math.max(0,(u-0.43)/0.57);
      const val=1-ease(t)-0.025*Math.sin(Math.PI*Math.max(0,(t-0.65)/0.35));
      pos(val);
    },()=>{
      portrait.style.transform='';
      main.classList.remove('ambush');
      button.disabled=false;
      music.fx('unlock');
    });
  }

  // Multi-tap punch comedy (GSAP-powered for 100% iOS Safari reliability)
  function punchBepo(){
    const wrap=$('#bobble span'), stars=[...document.querySelectorAll('#pow i')];
    music.unlock();
    music.say(true);
    if(!slow||typeof gsap==='undefined')return;
    const sign=Math.random()<0.5?1:-1;
    const angle=sign*(11+Math.random()*13);
    const x=sign*(12+Math.random()*10);
    const y=-(5+Math.random()*10);

    gsap.killTweensOf(wrap);
    gsap.timeline()
      .to(wrap,{x,y,rotation:angle,duration:0.065,ease:'power2.out'})
      .to(wrap,{x:-x*0.32,y:4,rotation:-angle*0.32,duration:0.12,ease:'power2.inOut'})
      .to(wrap,{x:0,y:0,rotation:0,duration:0.16,ease:'power2.out'});

    stars.forEach((star,j)=>{
      gsap.killTweensOf(star);
      const a=j*Math.PI/3+Math.random()*0.35;
      gsap.fromTo(star,
        {opacity:1,x:0,y:0,scale:0.4,rotation:0},
        {opacity:0,x:Math.cos(a)*92,y:Math.sin(a)*72,scale:1.15,rotation:110,duration:0.34,ease:'power2.out'}
      );
    });
  }

  // Canvas ambient particles & golden star-capture ribbon
  function burst(x,y,r,col){
    for(let i=0;i<Math.min(24,r+2);i++){
      const a=i*2.399, d=r*(0.52+0.48*Math.random());
      particles.push({x,y,dx:d*Math.cos(a),dy:d*Math.sin(a),t:performance.now(),col});
    }
  }

  let nextFirework=0, lastPaint=0;
  function paint(now){
    requestAnimationFrame(paint);
    if(document.hidden||main.classList.contains('hiking'))return;
    if(!rope&&particles.length===0&&now-lastPaint<(slow?33:220))return;
    lastPaint=now;

    const w=stage.clientWidth, h=stage.clientHeight;
    if(!w||!h)return;
    const dpr=Math.min(1.5,window.devicePixelRatio||1);
    const cw=Math.round(w*dpr), ch=Math.round(h*dpr);
    if(cv.width!==cw||cv.height!==ch){
      cv.width=cw;cv.height=ch;
      ctx.setTransform(dpr,0,0,dpr,0,0);
    }
    ctx.clearRect(0,0,w,h);

    if(slow){
      ctx.save();
      const land=Number(main.dataset.land||0);
      // Scene 0: serene falling snow
      if(land===0){
        ctx.fillStyle='rgba(255,252,245,0.68)';
        for(let i=0;i<30;i++){
          const sx=((i*0.618)%1)*w+9*Math.sin(i+now/2600);
          const sy=(i*73+now*(0.011+(i%3)*0.005))%h;
          ctx.beginPath();ctx.arc(sx,sy,0.8+(i%3)*0.45,0,Math.PI*2);ctx.fill();
        }
      }
      // Scene 1: gentle forest butterflies & sun motes
      if(land===1&&state==='ready'){
        for(let i=0;i<4;i++){
          ctx.save();
          ctx.translate(w*(0.48+0.34*Math.sin(now/2100+i*6)),h*(0.44+0.12*Math.sin(now/1400+3*i)));
          ctx.rotate(Math.sin(now/560+i)*0.5);
          ctx.scale(0.6+0.4*Math.cos(now/62),1);
          ctx.fillStyle=['#f9d976','#a8e8f0','#f7b08c'][i%3];
          ctx.globalAlpha=0.8;
          for(const d of [-1,1]){ctx.beginPath();ctx.ellipse(d*3.5,0,3.5,6,d*0.5,0,Math.PI*2);ctx.fill();}
          ctx.restore();
        }
      }
      // Scene 2: delicate waterfall mist shimmer
      if(land===2&&state==='ready'){
        ctx.fillStyle='rgba(255,255,255,0.28)';
        for(let j=0;j<24;j++){
          ctx.fillRect(w*(0.16+0.18*((j*0.618)%1)),h*(0.28+0.26*((now/820+j*0.37)%1)),1.2,10);
        }
      }
      // Scene 3: sea surface sparkles
      if(land===3&&state==='ready'){
        ctx.fillStyle='rgba(255,244,228,0.42)';
        for(let i=0;i<16;i++){
          ctx.globalAlpha=0.14+0.14*Math.sin(i+now/780);
          ctx.fillRect(w*(0.06+0.38*((i*0.37)%1)),h*(0.62+i*0.008),7+i*0.6,1.2);
        }
      }
      // Scene 5 & 6: serene twinkling night stars
      if(land>=5){
        ctx.fillStyle='#ffefca';
        for(let i=0;i<18;i++){
          ctx.globalAlpha=0.32+0.38*Math.sin(now/900+i*5.2);
          const tx=w*((i*0.618+0.08)%1), ty=h*((i*0.38+0.06)%0.42);
          ctx.fillRect(tx-1.5,ty,4,1);ctx.fillRect(tx,ty-1.5,1,4);
        }
      }
      // Scene 6: subtle golden orbit around the 7th special star
      if(land===6&&state==='ready'){
        ctx.translate(w*spots[6][0]/100,h*spots[6][1]/100);
        for(let j=0;j<8;j++){
          const a=j*2.4+now/1900;
          ctx.globalAlpha=0.5+0.35*Math.sin(a*3);
          ctx.fillStyle='#fff4bf';
          ctx.beginPath();ctx.arc(Math.cos(a)*w*0.16,Math.sin(a)*w*0.12,1.2+(j%3)*0.4,0,Math.PI*2);ctx.fill();
        }
      }
      ctx.restore();
    }

    // Golden capture ribbon from Mint's raised hand to star
    if(rope&&rope[2]>0){
      const [x,y,k,pull]=rope;
      const hr=heroWrap.getBoundingClientRect(), sr=stage.getBoundingClientRect();
      const u=hr.left-sr.left+hr.width*0.76;
      const v=hr.top-sr.top+hr.height*0.16;
      const X=u+(x*w/100-u)*k;
      const Y=v+(y*h/100-v)*k-36*Math.sin(k*Math.PI);
      ctx.save();
      ctx.strokeStyle='rgba(255,216,128,0.34)';
      ctx.lineWidth=6;
      const slack=1-Math.sin(Math.PI*pull), bow=(1-k)*48+slack*12;
      ctx.beginPath();
      ctx.moveTo(u,v);
      ctx.bezierCurveTo(u+(X-u)*0.24-bow,v+(Y-v)*0.3+bow*0.6,X-(X-u)*0.26+bow*0.5,Y+(v-Y)*0.25+slack*14,X,Y+10*k);
      ctx.stroke();
      ctx.strokeStyle='#ffe49c';
      ctx.lineWidth=2.4;
      ctx.stroke();
      ctx.restore();
    }

    // Celebratory fireworks during greeting
    if(slow&&(state==='greeting'||state==='extra')&&now>nextFirework){
      burst(nextFirework%2<1?18:82,8+Math.random()*10,26,['#ffcb77','#ff9a99','#b2e4ff'][Math.floor(Math.random()*3)]);
      music.fx('firework');
      nextFirework=now+1050+Math.random()*500;
    }

    // Particles
    particles=particles.filter(p=>{
      const t=(now-p.t)/1250;
      if(t>1)return false;
      const f=1-Math.pow(1-t,2.6);
      const px=(p.x+p.dx*f)*w/100;
      const py=p.y*h/100+(p.dy*f+16*t*t)*w/100;
      ctx.save();
      ctx.globalAlpha=Math.pow(1-t*t,2);
      ctx.fillStyle=p.col;
      ctx.beginPath();ctx.arc(px,py,1.8,0,Math.PI*2);ctx.fill();
      ctx.restore();
      return true;
    });
  }
  requestAnimationFrame(paint);

  function startGame(){
    $('#topbar').hidden=false;
    $('#loading').remove();
    let saved=null;
    try{saved=JSON.parse(localStorage.getItem(STORAGE_KEY));}catch{}
    if(Array.isArray(saved)&&Number.isInteger(saved[1])&&saved[1]>=0&&saved[1]<=7&&
      (saved[1]===7?['gift','greeting','extra','bonus']:saved[1]?['ready','wish']:['intro','letter','ready','wish']).includes(saved[0])){
      n=saved[1];
      show(saved[0]);
    }else{
      show('intro');
    }
  }

  async function boot(){
    enter('loading');
    const bar=$('#prog-bar'), splash=$('#loading');
    // Preload initial images & fonts
    const initImgs=['b0.webp','star.webp','mint-look.webp','mint-idle.webp','mint-happy.webp'];
    let doneCount=0;
    const total=initImgs.length+4;
    function bump(){
      doneCount++;
      bar.style.transform='scaleX('+Math.max(0.06,Math.min(1,doneCount/total)).toFixed(3)+')';
    }
    const imgTasks=initImgs.map(f=>loadImage(f).then(bump));
    const fontTasks=[400,500,600,700].map(w=>
      (document.fonts&&document.fonts.load?document.fonts.load(w+' 18px Mali','มิ้น'):Promise.resolve())
        .catch(()=>{}).then(bump)
    );
    // Faithful intentional 4.05s loading wait
    const minWait=new Promise(resolve=>{
      let shown=0,last=0;
      function tick(now){
        if(last&&!document.hidden) shown+=now-last;
        last=now;
        if(shown>=4050) resolve();
        else requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    });
    await Promise.all([...imgTasks,...fontTasks,minWait]);
    prepare(['b1.webp','mint-reach.webp','mint-walk1.webp','mint-walk2.webp']);
    splash.classList.add('out');
    setTimeout(startGame,480);
  }
  boot();
})();
