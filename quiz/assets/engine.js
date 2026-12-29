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
  function ranked(pool,key,jitter){
    return pool.filter(function(q){return !used[q.id];})
      .map(function(q){return {q:q,s:(q[key]||0)+Math.random()*jitter};})
      .sort(function(a,b){return b.s-a.s;}).map(function(x){return x.q;});
  }
  function take(pool,count,via,key,jitter){
    var cands=ranked(pool,key,jitter);
    for(var i=0;i<cands.length&&count>0;i++){used[cands[i].id]=1;
      out.push(Object.assign({},cands[i],{via:via}));count--;}
  }
  var mix=expectedMix(n);
  /* repeat first, higher frequency first; rest important ranked by
     source exam prestige, recent year and repeat proximity (imp) */
  take(DB.filter(function(q){return q.pools.indexOf('repeat')>=0;}),mix.repeat,'repeat','freq',1.2);
  take(DB.filter(function(q){return q.pools.indexOf('repeat')<0;}),n-out.length,'important','imp',2.5);
  if(out.length<n)take(DB,n-out.length,'important','imp',2.5);
  return shuffle(out).map(function(q){
    var order=shuffle(q.options.map(function(_,i){return i;}));
    return {id:q.id,q:q.q,options:order.map(function(i){return q.options[i];}),
      answer:order.indexOf(q.answer),exp:q.exp,source:q.source,pools:q.pools,via:q.via,kind:q.kind||'template',order:order};
  });
}
var POOLNAME={repeat:'বারবার আসা',important:'গুরুত্বপূর্ণ',recent:'সাম্প্রতিক'};

/* Result stages. Low marks: insult names, never Boss. High marks: Sir.
   Object varies every attempt and truly moves, taunting in a speech bubble. */
var RESULT_STAGES=[
 {key:'stage-bad',fx:'fx-bad',objs:['\u{1FAA3}','\u{1F9F9}','\u{1F99F}','\u{1F40C}','\u{1FAB0}','\u{1F9E6}'],
  title:'ছি ছি টোকাই! মশাটাও তোকে দেখে হেসে উড়ে গেল!',
  body:'এই নম্বর নিয়ে পরীক্ষার হলে ঢুকলে প্রশ্নপত্র নিজে উঠে পালাবে, আর চেয়ারটা বলবে, আমি বসব না ওর সঙ্গে। বইটা কি বালিশ, না মাথা রাখার ইট? এখনই নিচের rule note গুলো গিলে ফেলো, টোকাই।',
  lines:['টোকাই! মশারও বেশি নম্বর!','চেয়ারটা পালাচ্ছে!','বই কি বালিশ নাকি?','আমি তাড়া করব কিন্তু!','হাবিজাবি পড়া ছাড়, টোকাই!']},
 {key:'stage-bad',fx:'fx-bad2',objs:['\u{1F921}','\u{1F438}','\u{1FAB1}','\u{1F9FD}','\u{1F989}','\u{1F9C5}'],
  title:'হায়রে মোকাই! ব্যাঙটা লাফ দিয়ে তোর নম্বর টপকে গেল!',
  body:'অর্ধেকও হলো না, মোকাই। পুকুরের ব্যাঙ এখন তোর শিক্ষক, ও লাফে লাফে পাশ করে গেছে। এই লজ্জা থেকে বাঁচতে ভুলগুলোর rule note আজই মুখস্থ, নইলে কাল ব্যাঙটাই ক্লাস নেবে।',
  lines:['মোকাই! ব্যাঙ টপকে গেল!','পুকুরে ভর্তি হবি নাকি?','হাবিজাবি অবস্থা!','আমাকে ধরতে পারবি?','rule note পড়, তারপর আয়!']},
 {key:'stage-mid',fx:'fx-mid',objs:['\u{1F331}','\u{1F422}','\u{1F6B2}','\u{1FAB4}','\u{1F4DA}','\u{1F41B}'],
  title:'মোটামুটি! কচ্ছপটা হাঁটছে, খরগোশ এখনো ঘুমায়',
  body:'ভিত তৈরি, গতি কম। কচ্ছপের মতো এগোলেই হবে, শুধু মাঝপথে ঘুমিয়ে পড়ো না। ভুলগুলো শুধরে আরেক রাউন্ড দাও, ৮৫ পার হওয়া সময়ের ব্যাপার।',
  lines:['কচ্ছপ এগোচ্ছে!','ঘুমিয়ে পড়ো না!','ভুলগুলো দেখে নাও','৮৫ পার হতে হবে','আরেক রাউন্ড দাও']},
 {key:'stage-good',fx:'fx-good',objs:['\u{1F525}','\u{1F680}','\u{1F981}','\u{1F3C5}','\u{26A1}','\u{1F3AF}'],
  title:'বাহ স্যার! রকেটে আগুন, ছাদ ফুটো হয়ে গেছে!',
  body:'এই গতি থাকলে পরীক্ষার হলে এই topic এর নম্বর কেউ কাড়তে পারবে না, স্যার। প্রশ্নপত্র এখন আপনার নাম শুনলেই কাঁপে। শেষ ধাপটাই বাকি।',
  lines:['স্যার, রকেট উড়ছে!','ছাদ ফুটো, স্যার!','প্রশ্নপত্র কাঁপছে!','আরেকটু, স্যার!']},
 {key:'stage-good',fx:'fx-great',objs:['\u{1F451}','\u{1F48E}','\u{1F985}','\u{1F3C6}','\u{1F31F}','\u{1F3A9}'],
  title:'প্রায় রাজকীয়, স্যার! মুকুটটা মাপে মাপে হচ্ছে!',
  body:'শীর্ষের দরজায় দাঁড়িয়ে, স্যার, মুকুট প্রায় মাথায়। যে কয়টা ভুল গেল সেগুলোর rule note দেখলেই পরের বার সিংহাসন পাকা।',
  lines:['স্যার, মুকুট আসছে!','সিংহাসন কাছেই, স্যার!','পূর্ণ নম্বর হাতছানি দিচ্ছে!','সালাম, স্যার!']},
 {key:'stage-perfect',fx:'fx-perfect',objs:['\u{1F3C6}','\u{1F393}','\u{1F451}','\u{1F31F}','\u{1F48E}','\u{1F3C5}'],
  title:'পূর্ণ নম্বর, স্যার! আকাশ থেকে মুকুট বৃষ্টি!',
  body:'একটাও ভুল নেই, স্যার। এই মাথা নিয়ে পরীক্ষার হলে ঢুকুন, এই topic এর নম্বর আপনার পকেটে, আর বাকিরা শুধু তাকিয়ে থাকবে।',
  lines:['পূর্ণ নম্বর, স্যার!','মুকুট বৃষ্টি, স্যার!','একটাও ভুল নেই!','স্যার জিন্দাবাদ!']}
];
var RESULT_LINES=[[["ছি ছি টোকাই! মশাটাও তোকে দেখে হেসে উড়ে গেল!","এই নম্বর নিয়ে হলে ঢুকলে প্রশ্নপত্র নিজে উঠে পালাবে, চেয়ার বলবে আমি ওর সঙ্গে বসব না। বই কি বালিশ, না ইট? rule note গুলো এখনই গিলে ফেলো, টোকাই।"],["টোকাই! গাধাটা ঘাস খেতে খেতে তোর চেয়ে বেশি পেল!","গাধা অন্তত ঘাস চেনে, তুই option চিনলি না। এই নম্বর দেখে বইয়ের পাতা নিজে নিজে উল্টে লুকিয়ে গেছে। ভুলগুলোর rule note আজই মুখস্থ কর।"],["হায় টোকাই! শামুকটা হেঁটে তোর নম্বর টপকে গেল!","শামুক ধীর, তবু এগোয়। তুই বসে বসে পিছিয়ে গেলি। এখন rule note পড়ে শামুকের গতিতেই হোক, সামনে এগো।"],["টোকাই রে! কাকটা কা কা করে তোর উত্তর বলে দিল!","কাকের ডাকেও যুক্তি আছে, তোর দাগানোতে নেই। আন্দাজে দাগালে এমনই হয়। নিচের rule note পড়, তারপর আবার দে।"],["ছি টোকাই! বিড়ালটা ঘুমিয়ে ঘুমিয়ে বেশি পেল!","বিড়াল ঘুমায়, তবু ইঁদুর ধরে। তুই জেগে থেকে প্রশ্ন ধরতে পারলি না। চোখ খুলে rule note গুলো দেখ এবার।"],["টোকাই! ছাগলটা বেড়া টপকালো, তুই পাশ টপকাতে পারলি না!","ছাগল অন্তত লাফ দেয়। তোর লাফটা option এর গায়ে গিয়ে আটকে গেছে। ভুলের rule note শিখে আবার লাফ দে।"],["ওরে টোকাই! পিঁপড়ার সারি তোর নম্বর বয়ে নিয়ে গেল!","পিঁপড়া ছোট, তবু দল বেঁধে কাজ করে। তোর মাথার ভেতর দলটাই ঘুমিয়ে ছিল। rule note দিয়ে ওদের জাগা।"],["টোকাই! ব্যাঙটা পুকুরে লাফ দিল, তুই নম্বরে ডুবলি!","ব্যাঙ জানে কখন লাফ দিতে হয়। তুই না জেনে ঝাঁপ দিলি। আগে rule note, তারপর ঝাঁপ।"],["ছি ছি টোকাই! মুরগিটা ডিম পাড়লো, তুই শূন্য পাড়লি!","মুরগিরও ফল আছে, তোর খাতায় ফল নেই। এই লজ্জা ঘোচাতে ভুলগুলোর rule note আজই শেষ কর।"],["টোকাই! কুকুরটা লেজ নেড়ে তোকে সান্ত্বনা দিচ্ছে!","কুকুর বিশ্বস্ত, তাই পাশে আছে। নম্বরটা বিশ্বস্ত না। rule note পড়ে নম্বরটাকে বিশ্বস্ত বানা।"],["হায়রে টোকাই! হাঁসটা পানিতে ভাসলো, তুই তলিয়ে গেলি!","হাঁস ভাসতে জানে কারণ ও শিখেছে। তুই না শিখে নেমেছিস। rule note হলো তোর ভাসার কাঠ।"],["টোকাই! বানরটা গাছে উঠলো, তুই মাটিতেই পড়ে রইলি!","বানর চঞ্চল হলেও লক্ষ্যে ওঠে। তোর মন চঞ্চল, লক্ষ্য নেই। একটা একটা rule note ধরে ওঠ।"],["ছি টোকাই! ইঁদুরটা গর্তে লুকালো তোর নম্বর দেখে!","ইঁদুর ভয় পায় বিড়ালকে, আজ তোর নম্বরকে পেল। ভয় কাটাতে ভুলগুলো শুধরে নে।"],["টোকাই রে! গরুটা জাবর কাটলো, তুই প্রশ্ন কাটতে পারলি না!","গরু ধীরে ধীরে চিবিয়ে খায়, তুই প্রশ্ন না চিবিয়ে গিলেছিস। rule note ধীরে পড়, তারপর উত্তর দে।"],["ও টোকাই! তেলাপোকা উড়ে গেল, তুই বসেই রইলি!","তেলাপোকাও বিপদ বুঝে ওড়ে। তুই বিপদ বুঝলি ফল বেরোনোর পর। এখন rule note পড়ে উড়তে শেখ।"],["টোকাই! কচ্ছপটা খোলসে ঢুকলো লজ্জায়!","কচ্ছপ নিজের লজ্জায় না, তোর নম্বরে ঢুকেছে। ওকে বের করতে হলে পরের বার নম্বর বাড়া।"],["ছি টোকাই! মাছটা পানি ছাড়া লাফায়, তুই বই ছাড়া লাফালি!","মাছের লাফে প্রাণ বাঁচে না, তোর আন্দাজেও নম্বর বাঁচলো না। বইয়ের rule note এ ফিরে যা।"],["টোকাই! শিয়ালটা চালাকি করে পালালো, তুই ধরা খেলি!","শিয়াল চালাক, তুই চালাকি করতে গিয়ে ধরা। সোজা পথ rule note মুখস্থ, ওটাই আসল চালাকি।"],["হায় টোকাই! পাখিটা বাসা বানালো, তুই ভিতই বানাতে পারলি না!","পাখি খড়কুটো জুড়ে বাসা বানায়। তুই rule গুলো জুড়তে পারলি না। একটা একটা করে জোড়।"],["টোকাই! সাপটা খোলস বদলালো, তুই অভ্যাস বদলাতে পারলি না!","সাপ পুরনো খোলস ছাড়ে। তুই আন্দাজের অভ্যাস ছাড়। rule note পড়ে নতুন অভ্যাস বানা।"]],[["হায়রে মোকাই! ব্যাঙটা লাফ দিয়ে তোর নম্বর টপকে গেল!","অর্ধেকও হলো না, মোকাই। পুকুরের ব্যাঙ এখন তোর শিক্ষক। ভুলগুলোর rule note আজই মুখস্থ, নইলে কাল ব্যাঙটাই ক্লাস নেবে।"],["মোকাই! কচ্ছপটা অর্ধেক পথ গেল, তুই তারও পেছনে!","কচ্ছপ ধীর, তবু অর্ধেক পার। তুই অর্ধেকের আগেই হাঁপিয়ে গেলি। rule note পড়ে গতি বাড়া।"],["ওরে মোকাই! ছাগলটা দুই লাফে বেড়া পার, তুই এক লাফেই পড়লি!","ছাগলের লাফে হিসাব আছে। তোর হিসাবে গরমিল। ভুলের জায়গাগুলো rule note দিয়ে মেরামত কর।"],["মোকাই রে! বিড়ালটা নয় জীবন পেল, তুই এক জীবনেই হাঁপালি!","বিড়াল পড়ে গিয়েও ওঠে। তুই উঠতে চাইলে rule note গুলো আগে শেষ কর।"],["হায় মোকাই! কাকটা চালাকি করে খাবার নিল, তুই নম্বর নিতে পারলি না!","কাক সুযোগ চেনে। তুই সুযোগের প্রশ্নগুলো ছেড়ে দিলি। কোনগুলো সহজ ছিল, rule note দেখে বুঝে নে।"],["মোকাই! গাধাটা বোঝা বইলো, তুই বইয়ের বোঝাই বইতে পারলি না!","গাধা বোঝা বয়, অভিযোগ করে না। তুই বই খুলতেই অভিযোগ। আজ rule note গুলো শেষ করে দেখা।"],["ছি মোকাই! শামুকের খোলসে তোর নম্বর ঢুকে গেছে!","নম্বর এত ছোট যে শামুকের খোলসেই আটে। বড় করতে হলে ভুলগুলো শুধরাতে হবে।"],["মোকাই! হাঁসটা সাঁতার শিখলো, তুই এখনো পাড়ে দাঁড়িয়ে!","পাড়ে দাঁড়িয়ে সাঁতার হয় না, মোকাই। rule note পড়ে পানিতে নাম, মানে আবার পরীক্ষা দে।"],["ও মোকাই! বানরটা কলা পেল, তুই খোসাটা পেলি!","বানর লক্ষ্যে ঝাঁপ দেয়। তুই লক্ষ্য ছাড়া ঝাঁপ দিলি। rule note লক্ষ্য ঠিক করে দেবে।"],["মোকাই রে! ইঁদুরটা চিজ খেল, তুই ফাঁদে পড়লি!","ইঁদুর ফাঁদ চিনে এড়ায়, তুই option এর ফাঁদে পড়লি। ফাঁদ চেনার rule note গুলো পড়।"],["হায়রে মোকাই! মুরগিটা ভোরে উঠলো, তুই ঘুমিয়েই রইলি!","মুরগি ভোরে ওঠে বলে ডিম পাড়ে। তুই দেরি করে পড়লে নম্বরও দেরি করবে। আজ থেকেই শুরু।"],["মোকাই! কুকুরটা গন্ধ শুঁকে পথ পেল, তুই পথ হারালি!","কুকুর নাক দিয়ে পথ খোঁজে, তুই rule দিয়ে খুঁজতে পারলি না। নিচের note গুলোই তোর পথ।"],["ছি মোকাই! তেলাপোকা বেঁচে গেল, তোর নম্বর বাঁচলো না!","তেলাপোকা টিকে থাকে যেকোনো অবস্থায়। তোর প্রস্তুতি টিকলো না। rule note দিয়ে টেকসই বানা।"],["মোকাই! পিঁপড়া মিষ্টি পেল, তুই তিতা ফল পেলি!","পিঁপড়া পরিশ্রম করে মিষ্টি পায়। পরিশ্রম ছাড়া ফল তিতাই হয়, মোকাই।"],["ওরে মোকাই! শিয়ালটা আঙুর টক বললো, তুইও তাই বলবি নাকি!","আঙুর না পেয়ে টক বলা শিয়ালের কাজ। তুই আঙুর পেতে rule note পড়।"],["মোকাই! গরুটা মাঠে চরলো, তুই মাঠের বাইরেই রইলি!","মাঠে না নামলে খেলা হয় না। পরীক্ষায় নামার আগে rule note দিয়ে তৈরি হ।"],["হায় মোকাই! মাছটা জাল এড়ালো, তুই জালে আটকালি!","মাছ চালাকি করে জাল এড়ায়। option এর জাল এড়াতে rule জানতে হয়।"],["মোকাই রে! পাখিটা উড়তে শিখলো, তোর ডানা এখনো ভেজা!","ডানা শুকাতে রোদ লাগে, তোর লাগবে অনুশীলন। rule note পড়ে আবার ওড়।"],["ছি মোকাই! সাপটা সোজা পথে গেল, তুই বাঁকা পথে হারালি!","সাপ বাঁকা হলেও লক্ষ্যে পৌঁছায়। তুই লক্ষ্য হারিয়েছিস। rule note লক্ষ্য ফিরিয়ে দেবে।"],["মোকাই! হাতিটা ধীরে হেঁটেও পৌঁছালো, তুই দৌড়েও পৌঁছালি না!","হাতির গতি কম, দিক ঠিক। তোর দিক ভুল ছিল। rule note দিক ঠিক করে দেবে।"]],[["মোটামুটি! কচ্ছপটা হাঁটছে, খরগোশ এখনো ঘুমায়","ভিত তৈরি, গতি কম। কচ্ছপের মতো এগোলেই হবে, মাঝপথে ঘুমিয়ে পড়ো না। ভুলগুলো শুধরে আরেক রাউন্ড দাও।"],["অর্ধেক পার! পাখিটা ডানা মেলেছে, ওড়া বাকি","ডানা মেলেছো, এখন ওড়ার পালা। ভুলের rule note গুলো দেখলেই গতি বাড়বে।"],["মোটামুটি! নৌকা ভেসেছে, পাল তোলা বাকি","নৌকা পানিতে নেমেছে। পাল তুলতে হলে ভুলগুলো শুধরাতে হবে। আরেক রাউন্ড দাও।"],["ভালো শুরু! চারাগাছ উঠেছে, ফল ধরতে বাকি","চারা যত্ন পেলে গাছ হয়। rule note গুলোই যত্ন। আজকের ভুলগুলো কালকের ফল।"],["মোটামুটি! সাইকেল চলছে, গিয়ার বদলানো বাকি","প্যাডেল ঘুরছে। গিয়ার বদলালে গতি বাড়বে, মানে কঠিন প্রশ্নের rule শিখতে হবে।"],["অর্ধেকের বেশি! পাহাড়ের মাঝপথে উঠেছো","মাঝপথ থেকে চূড়া দেখা যায়। ভুলগুলো শুধরে উঠতে থাকো, থামলেই পিছলে যাবে।"],["মোটামুটি! রান্না অর্ধেক, লবণ দেওয়া বাকি","রান্না জমেছে, শেষের যত্ন বাকি। rule note গুলো সেই লবণ, ঠিকমতো দিলেই স্বাদ।"],["ভালো! মাছ সাঁতার কাটছে, স্রোতের বিপরীতে যাওয়া বাকি","স্রোতের সঙ্গে সবাই পারে। বিপরীতে পারলেই আসল দক্ষতা। কঠিনগুলোর rule দেখো।"],["মোটামুটি! ঘুড়ি উড়েছে, সুতো ছাড়া বাকি","ঘুড়ি আকাশে, এখন সুতো ছাড়লেই উঁচুতে যাবে। ভুল শুধরে আবার দাও।"],["অর্ধেক পার! বইয়ের মাঝখানে পৌঁছেছো","গল্প জমেছে মাঝখানে। শেষটা ভালো করতে ভুলগুলোর rule note পড়ে নাও।"],["মোটামুটি! ট্রেন চলছে, স্টেশন এখনো দূরে","ট্রেন লাইনে আছে। গতি বাড়াতে ভুলের জায়গাগুলো মেরামত করো।"],["ভালো শুরু! বীজ অঙ্কুরিত, রোদ পাওয়া বাকি","অঙ্কুর বেরিয়েছে। নিয়মিত অনুশীলনই রোদ। আজকের ভুল কাল শুধরে নাও।"],["মোটামুটি! সাঁতার শিখেছো, গভীরে যাওয়া বাকি","অগভীরে পারো, গভীরে যেতে rule গুলো পাকা করতে হবে। আরেক রাউন্ড দাও।"],["অর্ধেকের বেশি! দৌড়ের মাঝপথ, হাঁপানো চলবে না","মাঝপথে হাঁপালে শেষে পিছিয়ে যাবে। ভুলগুলো দেখে আবার দৌড়াও।"],["মোটামুটি! ছবি আঁকা অর্ধেক, রং দেওয়া বাকি","কাঠামো তৈরি, রং বাকি। rule note গুলো রংয়ের মতো, ছবিটা ফুটিয়ে তুলবে।"],["ভালো! গান সুরে আছে, তাল মেলানো বাকি","সুর ঠিক, তালে গরমিল। ভুলগুলো তালের ভুল, rule note দিয়ে মেলাও।"],["মোটামুটি! বাড়ির দেয়াল উঠেছে, ছাদ বাকি","দেয়াল শক্ত, ছাদ দিলেই বাড়ি। ভুল শুধরালেই প্রস্তুতি সম্পূর্ণ হবে।"],["অর্ধেক পার! নদী পার হচ্ছো, ওপার দেখা যায়","ওপার কাছে। স্রোতের টান সামলে এগোও, rule note গুলো হাল ধরবে।"],["মোটামুটি! খেলা জমেছে, গোল দেওয়া বাকি","মাঠে আছো, আক্রমণে আছো। গোল পেতে ভুলের জায়গায় মন দাও।"],["ভালো শুরু! সূর্য উঠেছে, দুপুর হওয়া বাকি","সকাল ভালো গেছে। দুপুরের তাপ পেতে অনুশীলন চালিয়ে যাও।"]],[["বাহ স্যার! রকেটে আগুন, ছাদ ফুটো হয়ে গেছে!","এই গতি থাকলে পরীক্ষার হলে এই topic এর নম্বর কেউ কাড়তে পারবে না, স্যার। প্রশ্নপত্র এখন আপনার নাম শুনলেই কাঁপে।"],["স্যার! নিউটন আপেল দেখে ভাবলেন, আপনি প্রশ্ন দেখে উত্তর পেলেন!","নিউটনের মতো পর্যবেক্ষণ আপনার। ভুল কয়টা শুধরালেই মাধ্যাকর্ষণের মতো নম্বর টানবে।"],["বাহ স্যার! এডিসন বাল্ব জ্বালালেন, আপনি মাথায় আলো জ্বালালেন!","এডিসনের ধৈর্য আপনার মধ্যে। শেষ ধাপটা পার হলেই আলো পুরো ঘরে ছড়াবে।"],["স্যার! গ্যালিলিও দূরবীনে দেখলেন, আপনি দূরের নম্বর দেখছেন!","দূরদৃষ্টি ঠিক আছে, স্যার। ভুলগুলো শুধরে নিলেই চূড়া হাতের মুঠোয়।"],["বাহ স্যার! সিংহ গর্জন করলো, প্রশ্নপত্র কাঁপলো!","সিংহের মতো আত্মবিশ্বাস। এখন শিকার মানে পূর্ণ নম্বর, একটু মনোযোগ বাকি।"],["স্যার! জগদীশচন্দ্র গাছের প্রাণ বুঝলেন, আপনি প্রশ্নের প্রাণ বুঝলেন!","প্রশ্নের ভেতরের কথা ধরতে পারছেন, স্যার। ভুলগুলো দেখলেই পূর্ণতা আসবে।"],["বাহ স্যার! বাজপাখির চোখ, সঠিক option এ নজর!","বাজপাখি লক্ষ্য ভোলে না। আপনার নজরও ঠিক জায়গায়। শেষ কয়টা ভুল শুধরে নিন।"],["স্যার! মাদাম কুরি গবেষণায় ডুবলেন, আপনি পড়ায় ডুবেছেন!","কুরির মতো অধ্যবসায় থাকলে ফল আসবেই। আরেক রাউন্ডে চূড়া ছোঁয়া যাবে।"],["বাহ স্যার! ঘোড়া ছুটছে, লাগাম আপনার হাতে!","গতি আর নিয়ন্ত্রণ দুটোই আছে। ভুলগুলো শুধরে নিলেই জয় নিশ্চিত।"],["স্যার! আইনস্টাইন আপেক্ষিকতা ভাবলেন, আপনি সময়ের হিসাব মেলালেন!","সময় আর উত্তরের হিসাব মিলেছে, স্যার। বাকি ভুলগুলো আপেক্ষিক, শুধরে নিলেই হবে।"],["বাহ স্যার! ঈগল আকাশে, নিচের সব ছোট দেখায়!","উঁচুতে উঠেছেন, স্যার। এখন নামার কথা নয়, আরও উঁচুতে ওঠার পালা।"],["স্যার! রামানুজন সংখ্যা ভালোবাসলেন, সংখ্যা আপনাকে ভালোবাসছে!","সংখ্যার সঙ্গে বন্ধুত্ব হয়ে গেছে। ভুল কয়টা মিটিয়ে নিলেই বন্ধুত্ব পাকা।"],["বাহ স্যার! চিতা দৌড়ালো, বাতাস পেছনে পড়লো!","চিতার গতি আপনার উত্তরে। গতি ধরে রাখতে ভুলগুলো দেখে নিন।"],["স্যার! হকিং মহাবিশ্ব ভাবলেন, আপনি সিলেবাস জয় করছেন!","বড় ভাবনা আপনার মধ্যে, স্যার। ছোট ভুলগুলো শুধরালেই মহাজয়।"],["বাহ স্যার! তলোয়ার ঝলসালো, প্রশ্ন কাটা পড়লো!","ধার ঠিক আছে। শেষের ভুলগুলো শান দিলেই তলোয়ার আরও ধারালো হবে।"],["স্যার! সত্যেন্দ্রনাথ বসু কণা বুঝলেন, আপনি প্রশ্নের কণা বুঝলেন!","ক্ষুদ্র জিনিস ধরতে পারছেন, স্যার। এটাই বড় জয়ের লক্ষণ।"],["বাহ স্যার! ডলফিন লাফ দিলো, ঢেউ আপনার পক্ষে!","ঢেউ আপনার পক্ষে বইছে। ভুলগুলো শুধরে নিলে তীরে পৌঁছানো নিশ্চিত।"],["স্যার! ডারউইন বিবর্তন বুঝলেন, আপনার প্রস্তুতি বিবর্তিত হচ্ছে!","প্রতিদিন আগের চেয়ে ভালো হচ্ছেন, স্যার। এই ধারা ধরে রাখুন।"],["বাহ স্যার! আগ্নেয়গিরি জাগলো, লাভা ছুটছে!","ভেতরের শক্তি বেরিয়ে আসছে। ভুলগুলো ঠান্ডা করে নিলেই পূর্ণ বিস্ফোরণ।"],["স্যার! কালাম স্বপ্ন দেখলেন, আপনি স্বপ্ন ছুঁতে চলেছেন!","কালামের মতো স্বপ্ন আর পরিশ্রম থাকলে আকাশও সীমা নয়, স্যার।"]],[["প্রায় রাজকীয়, স্যার! মুকুটটা মাপে মাপে হচ্ছে!","শীর্ষের দরজায় দাঁড়িয়ে, স্যার, মুকুট প্রায় মাথায়। ভুল কয়টার rule note দেখলেই সিংহাসন পাকা।"],["স্যার! আইনস্টাইন হাসলেন, আপনার মাথা দেখে!","আইনস্টাইনের মতো চিন্তা আপনার। একটুখানি বাকি, পূর্ণ নম্বর হাতছানি দিচ্ছে।"],["বাহ স্যার! সিংহাসনের সিঁড়িতে পা পড়েছে!","আর এক ধাপ, স্যার। ভুলগুলো শুধরে নিলেই রাজা হওয়া নিশ্চিত।"],["স্যার! নিউটনের আপেল আপনার মাথায় পড়লো জ্ঞান হয়ে!","মাধ্যাকর্ষণের মতো নম্বর আপনার দিকে টানছে। শেষ ভুলগুলো ঝেড়ে ফেলুন।"],["প্রায় পূর্ণ, স্যার! চাঁদটা হাতের কাছে!","চাঁদ ছোঁয়ার দূরত্বে আছেন। ভুল কয়টা দেখলেই ছোঁয়া হয়ে যাবে।"],["স্যার! মাদাম কুরি নোবেল পেলেন, আপনি পূর্ণ নম্বরের দরজায়!","কুরির অধ্যবসায় আপনার মধ্যে, স্যার। দরজা খুলতে আরেক রাউন্ডই যথেষ্ট।"],["বাহ স্যার! হীরা ঝলসাচ্ছে, কাটা প্রায় নিখুঁত!","হীরার মতো ঝলক আপনার প্রস্তুতিতে। ছোট খুঁতগুলো শুধরে নিলেই নিখুঁত।"],["স্যার! রামানুজনের খাতা আপনার হাতে মানায়!","সংখ্যা আর যুক্তিতে আপনি প্রায় নিখুঁত। ভুলগুলো দেখলেই পূর্ণতা।"],["প্রায় রাজা, স্যার! প্রজারা অপেক্ষা করছে!","রাজ্য আপনার অপেক্ষায়। শেষ ভুলগুলো শুধরে সিংহাসনে বসুন।"],["স্যার! গ্যালিলিও বললেন পৃথিবী ঘোরে, আপনার নম্বরও ঘুরে উপরে উঠছে!","সত্যের পক্ষে থাকলে জয় আসে, স্যার। আপনি সঠিক পথেই আছেন।"],["বাহ স্যার! ঈগল চূড়ায় বসেছে, আকাশ নিচে!","চূড়ার কাছাকাছি পৌঁছেছেন। বাকি পথটুকু ভুল শুধরে পার হোন।"],["স্যার! জগদীশচন্দ্রের গাছ আপনার সাফল্যে ফুল ফোটালো!","যত্নের ফল ফুটেছে, স্যার। শেষ যত্নটুকু দিলেই ফল পাকবে।"],["প্রায় নিখুঁত, স্যার! ঘড়ির কাঁটা আপনার পক্ষে!","সময় আপনার পক্ষে। ভুল কয়টা শুধরে নিলেই পূর্ণ নম্বর সময়মতো আসবে।"],["স্যার! হকিং মহাবিশ্বের রহস্য খুঁজলেন, আপনি প্রশ্নের রহস্য ভাঙলেন!","রহস্য ভাঙার ক্ষমতা আপনার আছে, স্যার। শেষ রহস্যটুকু বাকি।"],["বাহ স্যার! সোনার পদক গলায় ওঠার অপেক্ষায়!","পদক প্রায় আপনার। ভুলগুলো দেখে নিলেই গলায় উঠবে।"],["স্যার! সত্যেন্দ্রনাথ বসুর নামে কণা, আপনার নামে সাফল্য!","নাম করার মতো প্রস্তুতি আপনার, স্যার। পূর্ণ নম্বরেই নাম পাকা হবে।"],["প্রায় জয়, স্যার! পতাকা হাতে উঠেছে!","পতাকা তুলেছেন, এখন গেঁথে দেওয়ার পালা। ভুল শুধরে আবার দাও।"],["স্যার! ডারউইনের যোগ্যতম আপনি, টিকে গেছেন শীর্ষে!","যোগ্যতার প্রমাণ দিয়েছেন। শীর্ষ ধরে রাখতে ভুলগুলো শুধরান।"],["বাহ স্যার! সূর্য মাথার উপরে, ছায়া পায়ের নিচে!","দুপুরের সূর্যের মতো উজ্জ্বল আপনার প্রস্তুতি, স্যার।"],["স্যার! কালামের রকেট আকাশ ছুঁলো, আপনিও ছুঁতে চলেছেন!","আকাশ ছোঁয়ার দূরত্বে আছেন, স্যার। শেষ ধাপটা পার হোন।"]],[["পূর্ণ নম্বর, স্যার! আকাশ থেকে মুকুট বৃষ্টি!","একটাও ভুল নেই, স্যার। এই মাথা নিয়ে হলে ঢুকুন, এই topic এর নম্বর আপনার পকেটে।"],["স্যার! আইনস্টাইনও হাততালি দিলেন!","আইনস্টাইনের মতো নিখুঁত চিন্তা, স্যার। একটাও ভুল নেই, অভিনন্দন।"],["পূর্ণ নম্বর, স্যার! সিংহাসনে বসে গেছেন!","রাজা হয়ে গেছেন এই topic এ, স্যার। মুকুট আপনার মাথায় মানিয়েছে।"],["স্যার! নিউটনের সূত্রের মতো নিখুঁত উত্তর!","প্রতিটা উত্তর জায়গামতো, স্যার। মাধ্যাকর্ষণের মতোই অব্যর্থ।"],["পূর্ণ নম্বর, স্যার! চাঁদ ছুঁয়ে ফেললেন!","চাঁদ ছোঁয়ার মতো কীর্তি, স্যার। এই topic এখন আপনার দখলে।"],["স্যার! মাদাম কুরির মতো অধ্যবসায়ের পূর্ণ ফল!","কুরির মতো পরিশ্রমের ফল পূর্ণ নম্বর, স্যার। অভিনন্দন।"],["পূর্ণ নম্বর, স্যার! হীরা নিখুঁত কাটা!","একটাও খুঁত নেই, স্যার। হীরার মতো ঝলমলে ফলাফল।"],["স্যার! রামানুজন খাতা বন্ধ করে হাসলেন!","সংখ্যা আর যুক্তি সব মিলেছে, স্যার। পূর্ণ নম্বর আপনার প্রাপ্য।"],["পূর্ণ নম্বর, স্যার! প্রজারা জয়ধ্বনি দিচ্ছে!","রাজ্যের জয়ধ্বনি আপনার নামে, স্যার। এই topic জয় সম্পন্ন।"],["স্যার! গ্যালিলিওর দূরবীনে আপনার সাফল্য দেখা গেল!","দূর থেকে দেখা যায় এমন সাফল্য, স্যার। একটাও ভুল নেই।"],["পূর্ণ নম্বর, স্যার! ঈগল চূড়ায়, আকাশ নিচে!","চূড়ায় পৌঁছে গেছেন, স্যার। নিচের সবাই তাকিয়ে আছে।"],["স্যার! জগদীশচন্দ্রের গাছ ফুলে ভরে গেল!","আপনার সাফল্যে প্রকৃতিও খুশি, স্যার। পূর্ণ নম্বর অভিনন্দন।"],["পূর্ণ নম্বর, স্যার! ঘড়ি থেমে গেল বিস্ময়ে!","সময়ের আগেই নিখুঁত শেষ, স্যার। এমন ফল সবার হয় না।"],["স্যার! হকিং মহাবিশ্ব দেখলেন, আপনি সিলেবাস জয় করলেন!","মহাজয়ের মতো ফল, স্যার। একটাও ভুল নেই।"],["পূর্ণ নম্বর, স্যার! সোনার পদক গলায়!","পদক আপনার গলায় মানিয়েছে, স্যার। এই topic সম্পূর্ণ জয়।"],["স্যার! সত্যেন্দ্রনাথ বসুর মতো নাম করার ফল!","নাম করার মতো ফলাফল, স্যার। পূর্ণ নম্বরে অভিনন্দন।"],["পূর্ণ নম্বর, স্যার! পতাকা চূড়ায় গেঁথে দিলেন!","জয়ের পতাকা গাঁথা হয়ে গেছে, স্যার। কেউ নামাতে পারবে না।"],["স্যার! ডারউইনের যোগ্যতম প্রমাণিত!","যোগ্যতার চূড়ান্ত প্রমাণ পূর্ণ নম্বর, স্যার। অভিনন্দন।"],["পূর্ণ নম্বর, স্যার! সূর্য আপনার মাথায় মুকুট পরালো!","উজ্জ্বলতম ফল, স্যার। এই topic এখন আপনার রাজ্য।"],["স্যার! কালামের রকেটের মতো আকাশ জয়!","আকাশ জয় করে ফেললেন, স্যার। পূর্ণ নম্বরে স্যালুট।"]]];

/* Object must match the title: animal/scientist/object named in the title
   is the animated object. No random mismatch, no sandal. */
var TITLE_OBJ=[
 ['মশা','\u{1F99F}'],['গাধা','\u{1FACF}'],['শামুক','\u{1F40C}'],['কাক','\u{1F426}'],
 ['বিড়াল','\u{1F431}'],['ছাগল','\u{1F410}'],['পিঁপড়া','\u{1F41C}'],['ব্যাঙ','\u{1F438}'],
 ['মুরগি','\u{1F414}'],['কুকুর','\u{1F436}'],['হাঁস','\u{1F986}'],['বানর','\u{1F412}'],
 ['ইঁদুর','\u{1F42D}'],['গরু','\u{1F42E}'],['তেলাপোকা','\u{1FAB3}'],['কচ্ছপ','\u{1F422}'],
 ['মাছ','\u{1F41F}'],['শিয়াল','\u{1F98A}'],['সাপ','\u{1F40D}'],['হাতি','\u{1F418}'],
 ['খরগোশ','\u{1F407}'],['সিংহ','\u{1F981}'],['বাজপাখি','\u{1F985}'],['ঈগল','\u{1F985}'],
 ['ঘোড়া','\u{1F434}'],['চিতা','\u{1F406}'],['ডলফিন','\u{1F42C}'],['পাখি','\u{1F426}'],
 ['নিউটন','\u{1F34E}'],['এডিসন','\u{1F4A1}'],['গ্যালিলিও','\u{1F52D}'],['আইনস্টাইন','\u{1F9E0}'],
 ['মাদাম কুরি','\u{2697}\u{FE0F}'],['কুরি','\u{2697}\u{FE0F}'],['রামানুজন','\u{1F522}'],
 ['জগদীশচন্দ্র','\u{1F33F}'],['হকিং','\u{1F30C}'],['ডারউইন','\u{1F422}'],['কালাম','\u{1F680}'],
 ['সত্যেন্দ্রনাথ','\u{269B}\u{FE0F}'],['রকেট','\u{1F680}'],['মুকুট','\u{1F451}'],['হীরা','\u{1F48E}'],
 ['পদক','\u{1F3C5}'],['পতাকা','\u{1F6A9}'],['চাঁদ','\u{1F319}'],['সূর্য','\u{2600}\u{FE0F}'],
 ['আগ্নেয়গিরি','\u{1F30B}'],['তলোয়ার','\u{2694}\u{FE0F}'],['পাহাড়','\u{26F0}\u{FE0F}'],
 ['চারাগাছ','\u{1F331}'],['চারা','\u{1F331}'],['বীজ','\u{1F331}'],['সাইকেল','\u{1F6B2}'],
 ['নৌকা','\u{26F5}'],['ঘুড়ি','\u{1FA81}'],['ট্রেন','\u{1F686}'],['বই','\u{1F4DA}'],
 ['নদী','\u{1F30A}'],['ঢেউ','\u{1F30A}'],['ঘড়ি','\u{23F0}'],['সিংহাসন','\u{1F451}'],
 ['রাজা','\u{1F451}'],['রাজকীয়','\u{1F451}'],['জয়','\u{1F3C6}'],['পূর্ণ নম্বর','\u{1F3C6}'], ['রান্না','\u{1F373}'],['সাঁতার','\u{1F3CA}'],['দৌড়','\u{1F3C3}'],['ছবি','\u{1F3A8}'],
 ['গান','\u{1F3B5}'],['খেলা','\u{26BD}'],['বাড়ি','\u{1F3E0}'],['দেয়াল','\u{1F9F1}'],
 ['গল্প','\u{1F4D6}'],['সুর','\u{1F3B5}']
];
function stageObjForTitle(title){
  for(var i=0;i<TITLE_OBJ.length;i++){
    if(title.indexOf(TITLE_OBJ[i][0])>=0)return TITLE_OBJ[i][1];
  }
  return null;
}
function resultStage(score,total){
  var pct=total>0?(score/total*100):0;
  var i=pct>=100?5:(pct>=85?4:(pct>=70?3:(pct>=50?2:(pct>25?1:0))));
  var s=RESULT_STAGES[i];
  var variants=RESULT_LINES[i]||[[s.title,s.body]];
  var lastLine=-1;
  try{lastLine=parseInt(localStorage.getItem('quizLastLine:'+i)||'-1',10);}catch(e){}
  var vi=Math.floor(Math.random()*variants.length);
  if(variants.length>1&&vi===lastLine)vi=(vi+1+Math.floor(Math.random()*(variants.length-1)))%variants.length;
  try{localStorage.setItem('quizLastLine:'+i,String(vi));}catch(e){}
  var title=variants[vi][0];
  var obj=stageObjForTitle(title);
  if(!obj){
    var last=null;try{last=localStorage.getItem('quizLastObj');}catch(e){}
    var pool=s.objs.filter(function(o){return o!==last;});
    obj=pool[Math.floor(Math.random()*pool.length)]||s.objs[0];
  }
  try{localStorage.setItem('quizLastObj',obj);}catch(e){}
  /* Bubble must speak about THIS title, never a fixed stage line naming
     a different animal. Fragment = title after the first exclamation. */
  var frag=title.split('!').slice(1).join('!').trim()||title;
  var neutral=['rule note পড়, তারপর আবার আয়!','ভুলগুলো দেখে আরেক রাউন্ড দাও!',
               'ভুলগুলো শুধরে আরেক রাউন্ড!','স্যার, আরেকটু হলেই পূর্ণ নম্বর!',
               'স্যার, মুকুট প্রায় মাথায়!','পূর্ণ নম্বর, স্যার!'][i];
  var lines=[frag,frag,neutral];
  return {index:i,pct:pct,key:s.key,fx:s.fx,obj:obj,title:title,body:variants[vi][1],lines:lines,variant:vi};
}
function startFx(stg){
  stopFx();
  if(!stg||!stg.fx)return;
  try{if(window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;}catch(e){}
  /* Rain glyphs match the hero object of THIS title, mixed with neutral
     sparkles only. No unrelated bucket, broom or crown rain. */
  var glyphs=[stg.obj,'\u{2728}',stg.obj,'\u{2B50}'];
  var wrap=document.createElement('div');
  wrap.id='fxRain';wrap.className='fxRain '+stg.fx;wrap.setAttribute('aria-hidden','true');
  var colors=['#E9B44C','#34B45A','#2EA0B4','#E65AAA','#9664E6','#F2F0E4'];
  var count=stg.fx==='fx-mid'?12:20;
  for(var i=0;i<count;i++){
    var el=document.createElement('span');
    if(glyphs){el.textContent=glyphs[i%glyphs.length];el.className='fxGlyph';}
    else{el.className='fxConfetti';el.style.background=colors[i%colors.length];}
    el.style.left=(Math.random()*98)+'vw';
    el.style.animationDelay=(Math.random()*1.6)+'s';
    el.style.animationDuration=(3.4+Math.random()*2.6)+'s';
    el.style.fontSize=(22+Math.random()*24)+'px';
    wrap.appendChild(el);
  }
  var hero=document.createElement('span');
  hero.id='fxHero';hero.className='fxHero '+stg.fx;hero.textContent=stg.obj||'';
  hero.setAttribute('aria-hidden','true');
  wrap.appendChild(hero);
  document.body.appendChild(wrap);
  fxTimer=setTimeout(stopFx,7600);
}
var fxTimer=null;
function stopFx(){
  if(fxTimer!==null){clearTimeout(fxTimer);fxTimer=null;}
  var old=document.getElementById('fxRain');
  if(old&&old.parentNode)old.parentNode.removeChild(old);
}
function startSpeech(lines,stg){
  startFx(stg);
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
    var kindLabel=q.kind==='fact'?'তথ্য জুটি মুখস্থ করো:':
      q.kind==='bank'?'বাড়তি তথ্য:':
      q.kind==='solver'?'হিসাবের ধাপ:':
      q.kind==='formula'?'সূত্রটা মনে রাখো:':'সহজ rule:';
    sec.querySelector('.noteLabel').textContent=
      state==='correct'?'ঠিক ধরেছো, '+kindLabel:
      (state==='wrong'?'কেন ভুল হলো, '+kindLabel:'বাদ গেছে, '+kindLabel);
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
  startSpeech(stg.lines,stg);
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
      clearState();stopSpeech();stopFx();submitted=false;frozenRemaining=null;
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
  Array.prototype.forEach.call(document.querySelectorAll('.presets button'),function(b){
    b.style.display=parseInt(b.dataset.n,10)<=maxN()?'':'none';
  });
  var n=validateCount(countInput.value);
  var note=document.getElementById('setupNote');
  var bits=[];
  if(META.total<150)bits.push('এই topic এ যাচাই করা প্রশ্ন আছে '+bn(META.total)+'টা, তাই সর্বোচ্চ '+bn(maxN())+' নম্বরের পরীক্ষা হবে। প্রশ্ন বানিয়ে বাড়ানো হয়নি।');
  else bits.push('এই topic এ যাচাই করা প্রশ্ন আছে '+bn(META.total)+'টা।');
  bits.push('বারবার আসা প্রশ্ন আছে '+bn(META.repeat)+'টা, সাম্প্রতিক '+bn(META.recent)+'টা।');
  bits.push('গুরুত্বপূর্ণ মানে বড় পরীক্ষা, সাম্প্রতিক সাল আর repeat এর কাছের প্রশ্ন আগে।');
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
