'use strict';
/* Shared non-technical quiz engine. Same design and rules as samas quiz:
   input N 1-150, half repeat half important, 36 seconds per question,
   +1 correct, -0.5 wrong, 0 blank, refresh restore, day night theme,
   custom modal, result stage with a living animated object. */
var SLUG = window.QUIZ_SLUG;
var STATE_KEY = 'quizState:' + SLUG;
var DB = null, META = null, qs = [], answers = [], deadline = 0, tick = null;
var submitted = false, frozenRemaining = null, speechTimer = null;
var quiz = document.getElementById('quiz');
var timerEl = document.getElementById('timer');
var BND = '০১২৩৪৫৬৭৮৯';
function bn(x){return String(x).replace(/[0-9]/g,function(d){return BND[d];});}
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){
  return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
function shuffle(a,rng){a=a.slice();rng=rng||Math.random;
  for(var i=a.length-1;i>0;i--){var j=Math.floor(rng()*(i+1));var t=a[i];a[i]=a[j];a[j]=t;}return a;}
function minutesText(n){var sec=n*36;var m=Math.floor(sec/60),s=sec%60;
  if(s===0)return bn(m)+' মিনিট';
  if(m===0)return bn(s)+' সেকেন্ড';
  return bn(m)+' মিনিট '+bn(s)+' সেকেন্ড';}
function formatClock(sec){sec=Math.max(0,Math.floor(sec));
  return String(Math.floor(sec/60)).padStart(2,'0')+':'+String(sec%60).padStart(2,'0');}
function maxN(){return Math.min(150,DB.length);}
function validateCount(v){
  var s=String(v||'').trim().replace(/[০-৯]/g,function(d){return BND.indexOf(d);});
  if(!/^\d+$/.test(s))return null;
  var n=parseInt(s,10);
  return (n>=1&&n<=maxN())?n:null;
}
function expectedMix(n){
  var repeatPool=DB.filter(function(q){return q.pools.indexOf('repeat')>=0;});
  var wantRepeat=Math.ceil(n/2);
  var repeat=Math.min(wantRepeat,repeatPool.length,n);
  return {repeat:repeat,important:n-repeat};
}
function pickQuestions(n){
  var used={},out=[];
  function take(pool,count,via){
    var cands=shuffle(pool.filter(function(q){return !used[q.id];}));
    for(var i=0;i<cands.length&&count>0;i++){used[cands[i].id]=1;
      out.push(Object.assign({},cands[i],{via:via}));count--;}
  }
  var mix=expectedMix(n);
  take(DB.filter(function(q){return q.pools.indexOf('repeat')>=0;}),mix.repeat,'repeat');
  take(DB.filter(function(q){return q.pools.indexOf('repeat')<0;}),n-out.length,'important');
  if(out.length<n)take(DB,n-out.length,'important');
  return shuffle(out).map(function(q){
    var order=shuffle(q.options.map(function(_,i){return i;}));
    return {id:q.id,q:q.q,options:order.map(function(i){return q.options[i];}),
      answer:order.indexOf(q.answer),exp:q.exp,source:q.source,pools:q.pools,via:q.via,order:order};
  });
}
var POOLNAME={repeat:'বারবার আসা',important:'গুরুত্বপূর্ণ',recent:'সাম্প্রতিক'};

/* Result stages. Low marks: insult names, never Boss. High marks: Sir.
   Object varies every attempt and truly moves, taunting in a speech bubble. */
var RESULT_STAGES=[
 {key:'stage-bad',objs:['\u{1FA74}','\u{1F9F9}','\u{1FAA3}','\u{1F9E6}','\u{1FAB3}','\u{1F40C}'],
  title:'ছি ছি টোকাই, এটা কী নম্বর!',
  body:'এই নম্বর দেখে বইটা নিজেই লজ্জায় মুখ লুকিয়েছে। বই কি শুধু বালিশ হিসেবে কাজে লাগে? এখনই নিচের rule note গুলো পড়ো।',
  lines:['টোকাই! এই নম্বর?','আমি তাড়া করব কিন্তু!','বইটা খুলেছিস কবে?','হাবিজাবি পড়া ছাড়!','আবার দে, দেখি পারিস কিনা!']},
 {key:'stage-bad',objs:['\u{1F921}','\u{1FAB0}','\u{1F99F}','\u{1F438}','\u{1FAB1}','\u{1F9FD}'],
  title:'হায়রে মোকাই, অর্ধেকও হলো না!',
  body:'পরীক্ষার হলে এই নম্বর নিয়ে ঢুকলে প্রশ্নপত্রই হেসে উঠবে। এই ঠাট্টা শুনতে না চাইলে ভুলগুলোর rule note আজই মুখস্থ করে ফেলো।',
  lines:['মোকাই! অর্ধেকও না?','প্রশ্নপত্র হাসছে!','হাবিজাবি অবস্থা!','আমাকে ধরতে পারবি?','rule note পড়, তারপর আয়!']},
 {key:'stage-mid',objs:['\u{1F331}','\u{1F422}','\u{1F6B2}','\u{1FAB4}','\u{1F4DA}','\u{1F41B}'],
  title:'মোটামুটি, গর্ব করার মতো না',
  body:'ভিত তৈরি হয়েছে। ভুলগুলো শুধরে নিলে ৮৫ পার হওয়া শুধু সময়ের ব্যাপার। আরেক রাউন্ড দাও।',
  lines:['আরেকটু হলেই হবে!','ভুলগুলো দেখে নাও','৮৫ পার হতে হবে','আরেক রাউন্ড দাও']},
 {key:'stage-good',objs:['\u{1F525}','\u{1F680}','\u{1F981}','\u{1F3C5}','\u{26A1}','\u{1F3AF}'],
  title:'বাহ স্যার, আগুন ধরিয়ে দিয়েছো!',
  body:'এই ধারাবাহিকতা থাকলে পরীক্ষার হলে এই topic এর নম্বর কেউ কাড়তে পারবে না। শেষ ধাপটাই বাকি, স্যার।',
  lines:['স্যার, আগুন!','এই তো চাই স্যার!','আরেকটু, স্যার!','নম্বর কেউ কাড়তে পারবে না!']},
 {key:'stage-good',objs:['\u{1F451}','\u{1F48E}','\u{1F985}','\u{1F3C6}','\u{1F31F}','\u{1F3A9}'],
  title:'প্রায় রাজকীয়, স্যার!',
  body:'একদম শীর্ষের দরজায় দাঁড়িয়ে, স্যার। যে কয়টা ভুল গেল, সেগুলোর rule note দেখলেই পরের বার পূর্ণ নম্বর।',
  lines:['স্যার, রাজকীয়!','শীর্ষের দরজায়, স্যার!','পূর্ণ নম্বর কাছেই!','সালাম, স্যার!']},
 {key:'stage-perfect',objs:['\u{1F3C6}','\u{1F393}','\u{1F451}','\u{1F31F}','\u{1F48E}','\u{1F3C5}'],
  title:'পূর্ণ নম্বর, স্যার! জয় সম্পন্ন!',
  body:'একটাও ভুল নেই, স্যার। এই মাথা নিয়েই পরীক্ষার হলে ঢোকো, এই topic এর নম্বর তোমার পকেটে।',
  lines:['পূর্ণ নম্বর, স্যার!','একটাও ভুল নেই!','স্যার জিন্দাবাদ!','নম্বর পকেটে, স্যার!']}
];
function resultStage(score,total){
  var pct=total>0?(score/total*100):0;
  var i=pct>=100?5:(pct>=85?4:(pct>=70?3:(pct>=50?2:(pct>25?1:0))));
  var s=RESULT_STAGES[i];
  var last=null;try{last=localStorage.getItem('quizLastObj');}catch(e){}
  var pool=s.objs.filter(function(o){return o!==last;});
  var obj=pool[Math.floor(Math.random()*pool.length)]||s.objs[0];
  try{localStorage.setItem('quizLastObj',obj);}catch(e){}
  return {index:i,pct:pct,key:s.key,obj:obj,title:s.title,body:s.body,lines:s.lines};
}
function startSpeech(lines){
  stopSpeech();
  var bubble=document.getElementById('stageBubble');
  var obj=document.getElementById('stageObj');
  if(!bubble||!obj||!lines||!lines.length)return;
  var i=0;
  function show(){
    bubble.textContent=lines[i%lines.length];i++;
    bubble.style.animation='none';void bubble.offsetWidth;bubble.style.animation='';
  }
  show();
  speechTimer=setInterval(show,2400);
  obj.addEventListener('click',function(){
    obj.classList.remove('kick');void obj.offsetWidth;obj.classList.add('kick');
    show();
  });
}
function stopSpeech(){if(speechTimer!==null){clearInterval(speechTimer);speechTimer=null;}}

function saveState(extra){
  try{
    var st={qs:qs,answers:answers,deadline:deadline,submitted:submitted,
      remainingAtSubmit:frozenRemaining};
    if(extra)Object.assign(st,extra);
    localStorage.setItem(STATE_KEY,JSON.stringify(st));
  }catch(e){}
}
function loadState(){
  try{
    var st=JSON.parse(localStorage.getItem(STATE_KEY)||'null');
    if(!st||!Array.isArray(st.qs)||!st.qs.length)return null;
    if(!Array.isArray(st.answers)||st.answers.length!==st.qs.length)return null;
    return st;
  }catch(e){return null;}
}
function clearState(){try{localStorage.removeItem(STATE_KEY);}catch(e){}}

function paintHeader(n){
  document.getElementById('scaleLine').textContent=bn(n)+' প্রশ্ন · '+minutesText(n);
  document.getElementById('ruleTotal').textContent='মোট '+bn(n)+' প্রশ্ন';
  document.getElementById('ruleTime').textContent='সময় '+minutesText(n);
}
function renderQuiz(){
  quiz.innerHTML='';
  var letters=['ক','খ','গ','ঘ','ঙ'];
  qs.forEach(function(q,qi){
    var sec=document.createElement('section');sec.className='q';
    var meta=document.createElement('div');meta.className='meta';
    var via=q.via||'important';
    meta.innerHTML='<span class="chip">'+POOLNAME[via]+'</span>'
      +(q.pools.indexOf('recent')>=0&&via!=='recent'?'<span class="chip">'+POOLNAME.recent+'</span>':'')
      +'<span class="mark"></span>';
    sec.appendChild(meta);
    var h=document.createElement('h2');
    h.textContent=bn(qi+1)+'. '+q.q;
    sec.appendChild(h);
    q.options.forEach(function(opt,oi){
      var b=document.createElement('button');b.type='button';b.className='opt';
      b.innerHTML='<span class="lt">'+letters[oi]+'</span><span>'+esc(opt)+'</span>';
      b.addEventListener('click',function(){
        if(submitted)return;
        answers[qi]=oi;refreshSelections();saveState();
      });
      sec.appendChild(b);
    });
    var exp=document.createElement('div');exp.className='exp';
    exp.innerHTML='<b class="noteLabel"></b> '+esc(q.exp.replace(/^সঠিক উত্তর:.*?।\s*/,''));
    sec.appendChild(exp);
    if(q.source){
      var src=document.createElement('div');src.className='src';
      src.textContent='উৎস: '+q.source;
      sec.appendChild(src);
    }
    quiz.appendChild(sec);
  });
}
function refreshSelections(){
  if(submitted)return;
  Array.prototype.forEach.call(quiz.children,function(sec,qi){
    Array.prototype.forEach.call(sec.querySelectorAll('.opt'),function(b,oi){
      b.classList.toggle('sel',answers[qi]===oi);
    });
  });
  updateBar();
}
function updateBar(){
  var n=answers.filter(function(a){return a!==null;}).length;
  document.getElementById('answered').textContent='দাগানো হয়েছে: '+bn(n)+' / '+bn(qs.length);
  document.getElementById('progfill').style.width=(qs.length?n/qs.length*100:0)+'%';
}
function remainingSeconds(){return Math.max(0,Math.ceil((deadline-Date.now())/1000));}
function renderTimer(){
  var left=remainingSeconds();
  timerEl.textContent='বাকি সময়: '+bn(formatClock(left));
  timerEl.classList.toggle('warn',left>0&&left<=300);
  return left;
}
function submitQuiz(auto){
  if(submitted)return false;
  submitted=true;
  if(frozenRemaining===null)frozenRemaining=auto?0:remainingSeconds();
  if(tick!==null){clearInterval(tick);tick=null;}
  timerEl.textContent='বাকি সময়: '+bn(formatClock(frozenRemaining));
  timerEl.classList.toggle('warn',frozenRemaining<=300);
  saveState({submitted:true,auto:!!auto,remainingAtSubmit:frozenRemaining});
  var correct=0,wrong=0,blank=0;
  qs.forEach(function(q,qi){
    var sec=quiz.children[qi];
    Array.prototype.forEach.call(sec.querySelectorAll('.opt'),function(b,oi){
      b.disabled=true;b.classList.remove('sel');
      if(oi===q.answer)b.classList.add('correct');
      else if(oi===answers[qi])b.classList.add('wrong');
    });
    sec.querySelector('.exp').style.display='block';
    var state=answers[qi]===null?'blank':(answers[qi]===q.answer?'correct':'wrong');
    sec.dataset.state=state;
    if(state==='correct')correct++;else if(state==='wrong')wrong++;else blank++;
    var badge=sec.querySelector('.mark');
    badge.className='mark '+(state==='correct'?'good':(state==='wrong'?'bad':'blank'));
    badge.textContent=state==='correct'?'+'+bn(1)+' নম্বর':
      (state==='wrong'?'−'+bn('0.5')+' নম্বর কাটা':bn(0)+' নম্বর (বাদ)');
    sec.querySelector('.noteLabel').textContent=
      state==='correct'?'ঠিক ধরেছো, rule টা মনে রাখো:':
      (state==='wrong'?'কেন ভুল হলো, সহজ rule:':'বাদ গেছে, সহজ rule টা শিখে নাও:');
  });
  var score=correct-wrong*0.5,total=qs.length;
  var stg=resultStage(score,total);
  var pctText=bn(Math.round(stg.pct*10)/10);
  var res=document.getElementById('result');
  res.style.display='block';
  res.innerHTML=(auto?'<div><b>সময় শেষ। উত্তর নিজে নিজে জমা হয়েছে।</b></div>':'')
    +'<div class="stage '+stg.key+'"><div class="actor">'
    +'<span class="obj" id="stageObj" role="button" aria-label="object টাকে ছুঁয়ে দেখো">'+stg.obj+'</span>'
    +'<span class="bubble" id="stageBubble"></span></div>'
    +'<h2>'+esc(stg.title)+'</h2><p>'+esc(stg.body)+'</p>'
    +'<span class="pct">প্রাপ্ত '+bn(score)+' / '+bn(total)+' · '+pctText+'%</span></div>'
    +'<div>তোমার নম্বর</div><div class="score">'+bn(score)+' / '+bn(total)+'</div>'
    +'<div class="stats"><span class="g">সঠিক: '+bn(correct)+'</span>'
    +'<span class="r">ভুল: '+bn(wrong)+' (কাটা '+bn(wrong*0.5)+')</span>'
    +'<span class="n">বাদ: '+bn(blank)+'</span></div>';
  document.getElementById('submit').style.display='none';
  document.getElementById('again').style.display='block';
  document.getElementById('filters').style.display='flex';
  startSpeech(stg.lines);
  res.scrollIntoView({behavior:'smooth'});
  return true;
}
function beginExam(state){
  qs=state.qs;answers=state.answers;deadline=state.deadline;
  frozenRemaining=(state.remainingAtSubmit===undefined?null:state.remainingAtSubmit);
  submitted=false;stopSpeech();
  document.getElementById('setup').style.display='none';
  document.getElementById('examArea').style.display='block';
  document.getElementById('foot').style.display='block';
  document.getElementById('submit').style.display='block';
  document.getElementById('again').style.display='none';
  document.getElementById('filters').style.display='none';
  document.getElementById('result').style.display='none';
  paintHeader(qs.length);
  renderQuiz();refreshSelections();updateBar();
  if(state.submitted){submitQuiz(state.auto);return;}
  if(remainingSeconds()<=0){submitQuiz(true);return;}
  renderTimer();
  if(tick!==null)clearInterval(tick);
  tick=setInterval(function(){if(renderTimer()<=0)submitQuiz(true);},500);
}
/* custom modal, never browser confirm */
var modalOkHandler=null;
function showModal(o){
  document.getElementById('modalIcon').textContent=o.icon||'\u{1F914}';
  document.getElementById('modalTitle').textContent=o.title;
  document.getElementById('modalBody').textContent=o.body;
  var ok=document.getElementById('modalOk'),cancel=document.getElementById('modalCancel');
  ok.textContent=o.okText;cancel.textContent=o.cancelText;
  ok.className=o.danger?'danger':'';
  modalOkHandler=o.onOk;
  document.getElementById('modalWrap').classList.add('open');
  ok.focus();
}
function hideModal(){document.getElementById('modalWrap').classList.remove('open');modalOkHandler=null;}
document.getElementById('modalCancel').addEventListener('click',hideModal);
document.getElementById('modalOk').addEventListener('click',function(){
  var h=modalOkHandler;hideModal();if(h)h();
});
document.getElementById('submit').addEventListener('click',function(){
  var blank=answers.filter(function(a){return a===null;}).length;
  showModal({icon:'\u{1F4DD}',title:'উত্তর জমা দেবে?',
    body:blank?bn(blank)+'টা প্রশ্ন দাগানো হয়নি। না দাগালে ০ নম্বর, ভুল দাগালে ০.৫ কাটা। তবু জমা দিলে আর বদলানো যাবে না।'
              :'সব প্রশ্ন দাগানো হয়েছে। জমা দিলে আর বদলানো যাবে না।',
    okText:'হ্যাঁ, জমা দাও',cancelText:'না, আরেকটু দেখি',danger:blank>0,
    onOk:function(){submitQuiz(false);}});
});
document.getElementById('again').addEventListener('click',function(){
  showModal({icon:'\u{1F504}',title:'নতুন পরীক্ষা দেবে?',
    body:'এই ফলাফল মুছে যাবে, নতুন প্রশ্ন আসবে।',
    okText:'হ্যাঁ, নতুন পরীক্ষা',cancelText:'না, ফলাফল দেখি',
    onOk:function(){
      clearState();stopSpeech();submitted=false;frozenRemaining=null;
      document.getElementById('examArea').style.display='none';
      document.getElementById('foot').style.display='none';
      document.getElementById('setup').style.display='block';
      refreshSetup();window.scrollTo({top:0,behavior:'smooth'});
    }});
});
document.getElementById('fAll').addEventListener('click',function(){setFilter(false);});
document.getElementById('fWrong').addEventListener('click',function(){setFilter(true);});
function setFilter(wrongOnly){
  document.getElementById('fAll').classList.toggle('on',!wrongOnly);
  document.getElementById('fWrong').classList.toggle('on',wrongOnly);
  Array.prototype.forEach.call(quiz.children,function(sec){
    sec.style.display=(!wrongOnly||sec.dataset.state!=='correct')?'block':'none';
  });
}
/* theme */
var themeBtn=document.getElementById('themeBtn');
function paintThemeBtn(){
  themeBtn.textContent=document.documentElement.dataset.theme==='dark'?'\u{2600}\u{FE0F}':'\u{1F319}';
}
themeBtn.addEventListener('click',function(){
  var next=document.documentElement.dataset.theme==='dark'?'light':'dark';
  document.documentElement.dataset.theme=next;paintThemeBtn();
  try{localStorage.setItem('quizTheme',JSON.stringify({day:new Date().toDateString(),mode:next}));}catch(e){}
});
paintThemeBtn();
/* setup */
var countInput=document.getElementById('countInput');
function refreshSetup(){
  var err=document.getElementById('setupError');err.style.display='none';
  var n=validateCount(countInput.value);
  var note=document.getElementById('setupNote');
  var bits=[];
  if(META.total<150)bits.push('এই topic এ যাচাই করা প্রশ্ন আছে '+bn(META.total)+'টা, তাই সর্বোচ্চ '+bn(maxN())+' নম্বরের পরীক্ষা হবে। প্রশ্ন বানিয়ে বাড়ানো হয়নি।');
  else bits.push('এই topic এ যাচাই করা প্রশ্ন আছে '+bn(META.total)+'টা।');
  bits.push('বারবার আসা প্রশ্ন আছে '+bn(META.repeat)+'টা, সাম্প্রতিক '+bn(META.recent)+'টা।');
  if(META.repeat<Math.ceil(maxN()/2))bits.push('বারবার আসা কম থাকলে বাকিটা গুরুত্বপূর্ণ থেকে আসবে।');
  note.textContent=bits.join(' ');
  if(n){
    paintHeader(n);
    var mix=expectedMix(n);
    document.getElementById('setupPreview').textContent=bn(n)+' প্রশ্ন · '+minutesText(n)
      +' · বারবার '+bn(mix.repeat)+' · গুরুত্বপূর্ণ '+bn(mix.important);
  }else{
    document.getElementById('setupPreview').textContent='১ থেকে '+bn(maxN())+' এর মধ্যে যেকোনো সংখ্যা লেখো';
  }
  return n;
}
countInput.addEventListener('input',refreshSetup);
Array.prototype.forEach.call(document.querySelectorAll('.presets button'),function(b){
  b.addEventListener('click',function(){
    countInput.value=bn(Math.min(parseInt(b.dataset.n,10),maxN()));refreshSetup();
  });
});
document.getElementById('startBtn').addEventListener('click',function(){
  var n=validateCount(countInput.value);
  if(!n){
    var err=document.getElementById('setupError');
    err.textContent='১ থেকে '+bn(maxN())+' এর মধ্যে একটা সংখ্যা লেখো।';
    err.style.display='block';countInput.focus();return;
  }
  var picked=pickQuestions(n);
  beginExam({qs:picked,answers:picked.map(function(){return null;}),
    deadline:Date.now()+n*36*1000,submitted:false,remainingAtSubmit:null});
  saveState();
});
fetch('../data/'+SLUG+'.json').then(function(r){
  if(!r.ok)throw new Error('load failed');
  return r.json();
}).then(function(data){
  META=data;DB=data.questions;
  document.getElementById('topicTitle').textContent=data.title;
  refreshSetup();
  var restored=loadState();
  if(restored)beginExam(restored);
}).catch(function(){
  document.getElementById('setupPreview').textContent='প্রশ্ন লোড হয়নি। internet দেখে page টা আবার খোলো।';
});
