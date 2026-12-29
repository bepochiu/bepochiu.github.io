(() => {
  'use strict';
  const pref='mint2027.muted';
  let muted=false, ctx, master, bgm, env, sfx, noise, playing, loading;
  let current='intro', background=document.hidden;
  try { muted=localStorage.getItem(pref)==='1'; } catch {}
  const now=()=>ctx.currentTime;

  function b64ToBuffer(dataUrl){
    const comma=dataUrl.indexOf(',');
    const b64=comma>=0?dataUrl.slice(comma+1):dataUrl;
    const bin=atob(b64);
    const bytes=new Uint8Array(bin.length);
    for(let i=0;i<bin.length;i++) bytes[i]=bin.charCodeAt(i);
    return bytes.buffer;
  }

  async function loadAudioBytes(file, signal){
    const inline=window.__INLINE_ASSETS__&&window.__INLINE_ASSETS__[file];
    if(inline) return b64ToBuffer(inline);
    const res=await fetch('assets/'+file, signal?{signal}:undefined);
    if(!res.ok) throw new Error('Audio fetch failed: '+file);
    return res.arrayBuffer();
  }

  function decodeBuffer(raw){
    return new Promise((ok,fail)=>{
      const p=ctx.decodeAudioData(raw.slice(0), ok, fail);
      if(p&&typeof p.then==='function') p.then(ok, fail);
    });
  }

  function gain(level,out){
    const g=ctx.createGain();g.gain.value=level;g.connect(out);return g;
  }
  function approach(node,level,s=0.12){
    if(!ctx||!node)return;
    node.gain.cancelScheduledValues(now());
    node.gain.setTargetAtTime(level,now(),s);
  }
  function init(){
    const AC=window.AudioContext||window.webkitAudioContext;
    if(!AC||ctx)return;
    const c=new AC({latencyHint:'interactive'});
    ctx=c;
    const limiter=c.createDynamicsCompressor();
    limiter.threshold.value=-8;limiter.knee.value=4;
    limiter.ratio.value=12;limiter.attack.value=0.003;limiter.release.value=0.2;
    limiter.connect(c.destination);
    master=gain(0,limiter);bgm=gain(0.42,master);env=gain(0.14,master);sfx=gain(0.65,master);
    noise=c.createBuffer(1,c.sampleRate*3,c.sampleRate);
    const data=noise.getChannelData(0);
    for(let i=0;i<data.length;i++) data[i]=2*Math.random()-1;
    const wind=c.createBufferSource(),fl=c.createBiquadFilter(),osc=c.createOscillator();
    wind.buffer=noise;wind.loop=true;
    fl.type='lowpass';fl.frequency.value=440;fl.Q.value=0.5;
    wind.connect(fl);fl.connect(gain(0.24,env));
    osc.frequency.value=0.09;osc.connect(gain(160,fl.frequency));
    wind.start();osc.start();
    c.onstatechange=()=>{if(c.state==='interrupted'&&!background&&!muted)c.resume().catch(()=>{})};
  }
  function retire(){
    if(!playing)return;
    const {source,vol}=playing;playing=null;
    approach(vol,0,0.26);
    try{source.stop(now()+1.6);}catch{}
  }
  async function soundtrack(){
    if(!ctx||muted||background)return;
    const cue=current==='gift'?'special':current;
    if(loading&&loading.cue===cue)return;
    if(loading){loading.abort();loading=null;}
    if(playing&&playing.cue===cue)return;
    const ctrl=typeof AbortController!=='undefined'?new AbortController():{signal:undefined,abort(){}};
    ctrl.cue=cue;loading=ctrl;
    try{
      const raw=await loadAudioBytes('theme-'+cue+'.mp3',ctrl.signal);
      if(loading!==ctrl)return;
      const clip=await decodeBuffer(raw);
      if(loading!==ctrl)return;
      const source=ctx.createBufferSource(),vol=gain(0,bgm);
      source.buffer=clip;source.loop=true;source.connect(vol);
      source.onended=()=>{source.disconnect();vol.disconnect();};
      source.start();retire();
      playing={cue,source,vol};
      approach(vol,1,0.34);
    }catch{}
    finally{if(loading===ctrl)loading=null;}
  }

  const clips=new Map(),loadingClips=new Map(),bytes=new Map();
  let voice=null,impact=null,previous=0,request=0,wanted=false;
  function encoded(index){
    if(!bytes.has(index)){
      bytes.set(index,loadAudioBytes('cue'+index+'.mp3').catch(()=>{bytes.delete(index);return null;}));
    }
    return bytes.get(index);
  }
  function clip(index){
    if(clips.has(index))return Promise.resolve(clips.get(index));
    if(loadingClips.has(index))return loadingClips.get(index);
    const work=encoded(index)
      .then(data=>data?decodeBuffer(data):null)
      .then(buf=>{if(buf){bytes.delete(index);clips.set(index,buf);}return buf;})
      .catch(()=>null)
      .finally(()=>loadingClips.delete(index));
    loadingClips.set(index,work);
    return work;
  }
  function prime(){
    wanted=true;
    if(muted)return;
    for(let i=0;i<9;i++) ctx?clip(i):encoded(i);
  }
  function stopVoice(){
    request++;
    if(voice){voice.onended=null;try{voice.stop();}catch{}voice.disconnect();voice=null;}
    if(impact){try{impact.stop();}catch{}impact=null;}
    if(ctx)approach(bgm,0.42*(current==='bonus'?0.76:1),0.18);
  }
  function say(hit){
    if(!ctx||muted||background)return;
    stopVoice();
    const serial=request;
    let index=0;
    if(hit){
      index=1+Math.floor(Math.random()*(previous?7:8));
      if(previous&&index>=previous)index++;
      previous=index;
      const source=ctx.createBufferSource(),g=ctx.createGain(),f=ctx.createBiquadFilter(),t=now();
      source.buffer=noise;impact=source;
      f.type='lowpass';f.frequency.setValueAtTime(3100,t);f.frequency.exponentialRampToValueAtTime(135,t+0.063);
      g.gain.setValueAtTime(0.47,t);g.gain.exponentialRampToValueAtTime(0.0001,t+0.105);
      source.connect(f);f.connect(g);g.connect(sfx);
      source.onended=()=>{source.disconnect();f.disconnect();g.disconnect();if(impact===source)impact=null;};
      source.start(t,0,0.11);
    }
    function play(buffer){
      if(!buffer||serial!==request||muted||background)return;
      const source=ctx.createBufferSource();
      voice=source;source.buffer=buffer;source.connect(master);
      approach(bgm,0.095,0.018);
      source.onended=()=>{
        source.disconnect();
        if(voice===source){voice=null;approach(bgm,0.42*0.76,0.21);}
      };
      source.start();
    }
    if(clips.has(index))play(clips.get(index));else clip(index).then(play);
  }
  function scene(name){
    if(!['intro','ready','special','gift','greeting','bonus'].includes(name))return;
    if(current!==name)stopVoice();
    current=name;
    if(!ctx)return;
    if(!voice)approach(bgm,0.42*({special:0.57,gift:0.64,bonus:0.76}[name]||1),0.34);
    soundtrack();
  }
  function unlock(){
    if(background||muted)return;
    try{
      init();
      if(!ctx)return;
      if(ctx.state!=='running')ctx.resume().catch(()=>{});
      approach(master,1,0.035);
      scene(current);
      if(wanted)prime();
    }catch{}
  }
  function toggle(){
    muted=!muted;
    try{localStorage.setItem(pref,muted?'1':'0');}catch{}
    if(!muted)unlock();
    else if(ctx){stopVoice();approach(master,0,0.015);}
    return muted;
  }
  function lifecycle(hidden){
    background=hidden;
    if(!ctx)return;
    if(hidden){stopVoice();ctx.suspend().catch(()=>{});}
    else unlock();
  }
  document.addEventListener('visibilitychange',()=>lifecycle(document.hidden));
  window.addEventListener('pagehide',()=>lifecycle(true));
  window.addEventListener('pageshow',()=>lifecycle(document.hidden));
  // iOS Safari unlock on first touchstart, pointerdown, or click
  const onFirstGesture=()=>{if(!ctx||ctx.state!=='running')unlock();};
  document.addEventListener('touchstart',onFirstGesture,{capture:true,passive:true});
  document.addEventListener('pointerdown',onFirstGesture,{capture:true,passive:true});
  document.addEventListener('click',onFirstGesture,{capture:true,passive:true});

  function envelope(src,out,delay,life,level,attack=0.007){
    const t=now()+delay;
    const mix=gain(0,sfx);
    mix.gain.setValueAtTime(0,t);
    mix.gain.linearRampToValueAtTime(level,t+attack);
    mix.gain.exponentialRampToValueAtTime(0.00004,t+life);
    out.connect(mix);src.start(t);src.stop(t+life+0.01);
    src.onended=()=>{src.disconnect();out.disconnect();mix.disconnect();};
  }
  function note(freq,delay,life,level,end=freq,type='sine',attack=0.007){
    const o=ctx.createOscillator();
    o.type=type;o.frequency.setValueAtTime(freq,now()+delay);
    o.frequency.exponentialRampToValueAtTime(end,now()+delay+life*0.75);
    envelope(o,o,delay,life,level,attack);
  }
  function air(center,delay,life,amp,attack=0.018,finish=center){
    const src=ctx.createBufferSource(),f=ctx.createBiquadFilter();
    src.buffer=noise;f.type='bandpass';f.Q.value=0.8;
    f.frequency.setValueAtTime(center,now()+delay);
    f.frequency.exponentialRampToValueAtTime(finish,now()+delay+life*0.8);
    src.connect(f);envelope(src,f,delay,life,amp,attack);
  }
  function bell(freq,delay=0,level=0.12,life=1){
    note(freq,delay,life,level);
    note(freq*2.012,delay,life*0.47,level*0.24);
    note(freq*3.99,delay,life*0.22,level*0.12);
  }
  function wood(freq,delay=0,level=0.17){
    note(freq,delay,0.35,level,freq*0.99,'triangle');
    note(freq*3.68,delay,0.075,level*0.45);
    air(1550,delay,0.07,level*0.4,0.003);
  }
  let lastFire=-5;
  const effects={
    flutter(){for(let i=0;i<4;i++)air(2500,i*0.38,0.36,0.04,0.14,900);},
    land(){air(650,0,0.35,0.18);note(145,0,0.23,0.11,75);},
    open(){air(4200,0,0.18,0.13);wood(306,0.06);air(1900,0.12,0.6,0.12,0.16,5600);},
    cast(){air(520,0,0.75,0.14,0.25,3300);air(1250,0.28,0.45,0.07,0.09,450);},
    catch(){bell(1174.66);bell(1760,0.077,0.08);},
    pull(){note(1175,0,0.8,0.045,392,'sine',0.22);air(2150,0,0.66,0.052,0.22,400);},
    flip(){air(3500,0,0.42,0.112,0.1,1200);bell(880,0.09,0.075);bell(1318.5,0.21,0.067);},
    collect(){wood(740,0,0.105);bell(1108,0.11,0.11,0.68);},
    special(){[293.66,440,659.25,740,1108.73,1760].forEach((f,i)=>bell(f,i*0.081,0.078,2.2));},
    chest(){wood(176);air(770,0.15,0.92,0.13,0.24,300);note(210,0.1,0.74,0.05,389,'triangle',0.17);
      [369.99,440,587.33,880,1175,1479.98,1760].forEach((f,i)=>bell(f,0.55+i*0.108,0.081,1.7));},
    firework(){if(now()-lastFire<1.05)return;lastFire=now();
      air(240,0.08,1.26,0.26,0.038,130);note(117,0.08,0.88,0.09,52);air(2900,0.28,0.82,0.027,0.04,1280);},
    dirt(){air(1300,0,0.13,0.13,0.02,290);note(119,0,0.068,0.058,62);},
    deck(){wood(173,0,0.12);wood(315,0.042,0.065);},
    paving(){wood(438,0,0.07);note(197,0.017,0.064,0.07,94);air(3100,0,0.05,0.08,0.012,720);},
    step(){air(2200,0,0.17,0.11,0.019,570);air(440,0.02,0.19,0.12,0.02,120);note(144,0,0.09,0.038,70);},
    latch(){wood(334);note(1680,0.03,0.105,0.044,1350);bell(2450,0.055,0.025,0.2);},
    unlock(){[440,554.37,740,880,1174.66].forEach((f,i)=>{wood(f,i*0.09,0.105);bell(f,i*0.09,0.077,0.89);});},
    joke(){note(490,0,0.23,0.12,137,'triangle');note(147,0.078,0.42,0.145,475,'triangle');wood(261,0.27,0.1);},
    food(){wood(740);wood(988,0.116);bell(1479.98,0.14,0.054,0.55);}
  };
  function fx(name){if(ctx&&!background&&!muted)try{effects[name]&&effects[name]();}catch{}}
  window.music=Object.freeze({unlock,toggle,scene,fx,prime,say,get muted(){return muted;}});
})();
