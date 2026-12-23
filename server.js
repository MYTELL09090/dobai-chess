
const express = require('express');
const {spawn} = require('child_process');
const {Chess} = require('chess.js');
const path = require('path');
const app = express();

const enginePath = process.env.STOCKFISH_PATH || path.join(__dirname,'engine',process.platform==='win32'?'stockfish-windows-x86-64-universal.exe':'stockfish');

app.get('/',(_,res)=>res.sendFile(path.join(__dirname,'index.html')));
app.get('/index.html',(_,res)=>res.sendFile(path.join(__dirname,'index.html')));

app.get('/credits',(_,res)=>res.type('text/plain').send('DobAI Chess — interface et intégration.\nMoteur : Stockfish, projet libre sous GPL v3 : https://stockfishchess.org/ ; code source : https://github.com/official-stockfish/Stockfish.\nPièces : jeu Cburnett, distribué par Lichess : https://github.com/lichess-org/lila/tree/master/public/piece/cburnett.\nRègles : chess.js : https://github.com/jhlywa/chess.js.\n'));

let engine=null, ready=false, active=null, startupTimer=null, buffer='';
const queue=[];

function respond(job,status,data){
 if(!job.res.destroyed&&!job.res.headersSent)
  job.res.status(status).json(data);
}

function stopEngine(child,message){
 if(engine!==child)return;
 engine=null;
 ready=false;
 clearTimeout(startupTimer);
 buffer='';

 if(active){
  clearTimeout(active.timer);
  respond(active,503,{error:message});
  active=null;
 }

 for(const j of queue.splice(0))
  respond(j,503,{error:message});

 try{child.kill()}catch{}
 console.error(message);
}

function startEngine(){
 if(engine)return;

 const child=spawn(enginePath,[],{stdio:['pipe','pipe','pipe']});
 engine=child;
 ready=false;
 buffer='';

 const send=s=>child.stdin.write(s+'\n');

 startupTimer=setTimeout(()=>stopEngine(child,'Le moteur DobAI ne démarre pas'),15000);

 child.on('error',e=>stopEngine(child,'Le moteur DobAI ne démarre pas'));
 child.on('exit',()=>stopEngine(child,'Le moteur DobAI est arrêté'));
 child.stdin.on('error',()=>stopEngine(child,'Connexion au moteur interrompue'));
 child.stderr.on('data',d=>console.error(d.toString()));

 child.stdout.on('data',chunk=>{
  if(engine!==child)return;
  buffer+=chunk.toString();
  let i;

  while((i=buffer.indexOf('\n'))>=0){
   const line=buffer.slice(0,i).trim();
   buffer=buffer.slice(i+1);

   if(line==='uciok'){
    send('setoption name Threads value 1');
    send('setoption name Hash value 64');
    send('setoption name Skill Level value 20');
    send('setoption name UCI_LimitStrength value false');
    send('isready');
   }

   else if(line==='readyok'){
    clearTimeout(startupTimer);
    ready=true;
    console.log('Moteur DobAI prêt');
    nextSearch();
   }

   else if(active&&line.startsWith('info ')){
    const m=line.match(/\bscore (cp|mate) (-?\d+)/);

    if(m&&!/\b(lowerbound|upperbound)\b/.test(line)){
     const n=Number(m[2])*active.sign;
     active.score=m[1]==='cp'
      ?{cp:n}
      :{cp:Math.sign(n)*100000,mate:n};
    }
   }

   else if(active&&line.startsWith('bestmove ')){
    const j=active;
    active=null;
    clearTimeout(j.timer);

    const move=line.split(/\s+/)[1];

    if(j.kind==='move')
     respond(j,200,{move});
    else if(j.score&&(!j.played||move===j.played))
     respond(j,200,{...j.score,move});
    else
     respond(j,503,{error:'Score indisponible'});

    nextSearch();
   }
  }
 });

 send('uci');
}

function nextSearch(){
 if(!engine||!ready||active)return;

 for(let i=queue.length-1;i>=0;i--)
  if(queue[i].res.destroyed)queue.splice(i,1);

 if(!queue.length)return;

 const priority=queue.findIndex(j=>j.kind==='move');
 const job=queue.splice(priority<0?0:priority,1)[0];
 active=job;

 const child=engine;

 job.timer=setTimeout(()=>stopEngine(child,'Délai du moteur dépassé'),15000);

 child.stdin.write('position fen '+job.fen+'\n');

 child.stdin.write(job.kind==='move'?'go movetime 1000\n':('go movetime 900'+(job.played?' searchmoves '+job.played:'')+'\n'));
}

function endpoint(kind){
 return(req,res)=>{
  const fen=req.query.fen;
  let g;

  try{
   if(typeof fen!=='string'||fen.length>150||!/^[-a-zA-Z0-9/ ]+$/.test(fen))
    throw Error();

   g=new Chess(fen);
  }catch{
   return res.status(400).json({error:'FEN invalide'});
  }

  res.set('Cache-Control','no-store');

  let played=null;

  if(kind==='analyze'&&req.query.played!==undefined){
   played=req.query.played;

   if(typeof played!=='string'||! /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(played))
    return res.status(400).json({error:'Coup invalide'});

   if(!g.moves({verbose:true}).some(m=>m.from+m.to+(m.promotion||'')===played))
    return res.status(400).json({error:'Coup illégal'});
  }

  if(g.isGameOver()){
   const mate=g.isCheckmate();
   const cp=mate?(g.turn()==='w'?-100000:100000):0;

   return res.json(kind==='move'?{move:'(none)'}:{move:null,cp});
  }

  if(queue.length>=32)
   return res.status(503).json({error:'Serveur occupé, réessaie'});

  const job={
   kind,
   fen,
   res,
   played,
   sign:g.turn()==='w'?1:-1,
   score:null
  };

  queue.push(job);

  res.on('close',()=>{
   const i=queue.indexOf(job);
   if(i>=0)queue.splice(i,1);
  });

  startEngine();
  nextSearch();
 };
}

app.get('/move',endpoint('move'));
app.get('/analyze',endpoint('analyze'));

const port=process.env.PORT||3000;

app.listen(port,'0.0.0.0',()=>{
 console.log('DobAI Chess : port '+port);
 startEngine();
});
