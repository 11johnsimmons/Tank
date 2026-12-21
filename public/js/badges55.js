// 32-unit turret insignia. Cache reusable geometry, keep team colors live.
(function(){
 const ids=new Set(["yak","highland","lizard","puppy","watch","cross","trex","tigerFace","england","usa","drop","waves","storm","jadeWyrm","kame","thumb","sleigh","devil","pirate","axe","wingFoot","knives","thorns","charging","horse","rearHorse","piranha","fist","trophy","gold","note"]);
 const paths=new Map();
 window.TankBadges55=function(c,t){
  const e=t.emblem;if(!ids.has(e))return false;
  const ink=t.emblemColor||'#fff6dd',bg=t.color||'#243e3e',dark='#172628',white='#fffbee',gold='#ffcb47',red='#cf3539';
  c.save();c.scale(.0105,.0105);c.lineJoin='round';c.lineCap='round';
  function shape(d,col=ink,w=0){
   let p=paths.get(d);if(!p){p=new Path2D(d);paths.set(d,p)}
   if(w){c.strokeStyle=col;c.lineWidth=w;c.stroke(p)}
   else{c.fillStyle=col;c.fill(p)}
  }
  function dot(x,y,r,col=ink){c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fillStyle=col;c.fill()}
  function repeat(n,fn){c.save();for(let i=0;i<n;i++){fn(i);c.rotate(Math.PI*2/n)}c.restore()}
  function mirror(fn){c.save();fn();c.scale(-1,1);fn();c.restore()}
  function glyph(txt,col,size){c.fillStyle=col;c.textBaseline='middle';c.textAlign='center';c.font='900 '+size+'px system-ui, sans-serif';c.fillText(txt,0,1,30)}
  switch(e){
   case 'yak':case 'highland':{
    const yak=e==='yak';
    mirror(()=>shape(yak?'M5 -6Q14 -6 12 -15Q20 -5 8 -1Z':'M5 -6Q15 -5 17 -13Q18 0 6 -2Z',white));
    shape('M-10 -4Q-7 -12 0 -10Q9 -12 10 -4L12 9L8 6L7 13L4 10L0 15L-4 11L-7 13L-8 6L-12 9Z',yak?'#59423a':'#cc6e27');
    mirror(()=>{dot(5,0,1.9,white);dot(5,0,1.1,dark)});
    shape(yak?'M-10 -5L-4 -10L1 -8L5 -10L9 -6L3 -3L0 2L-2 -4L-7 -2Z':'M-11 -3L-5 -10L4 -11L11 -4L7 1L6 -4L1 4L0 -2L-4 3L-3 -3Z',yak?'#997665':'#ffaf50');
    shape('M-6 7Q-6 3 0 3Q6 3 6 7Q6 11 0 11Q-6 11 -6 7','#f2c498');mirror(()=>dot(2.5,6.5,1,dark));break;
   }
   case 'lizard':
    shape('M1 -11Q-6 -5 0 2C9 11 -11 8 -6 14Q-11 8 -3 6Q2 6 -3 2Q-9 -7 1 -11');
    shape('M-3 -4L-10 -6L-11 -11M-1 -4L6 -2L10 -6M-2 2L-9 1L-13 5M0 2L7 5L11 2',ink,2.6);
    dot(2,-10,5);dot(4,-11,1.3,bg);dot(-.5,-12,1,bg);break;
   case 'puppy':
    dot(0,0,12,'#ffe4ae');mirror(()=>shape('M5 -10Q14 -13 16 1Q14 8 10 4L6 -6Z','#905437'));
    dot(-5,-2,4.6,'#c47b3c');mirror(()=>{dot(5,-2,2.5,dark);dot(4.4,-3,1,white)});
    dot(0,10,3,'#ef7377');dot(0,5,6,white);shape('M-3 3Q0 1 3 3L0 6Z',dark);shape('M-4 7Q-2 9 0 6Q2 9 4 7',dark,1.2);break;
   case 'watch':
    shape('M-6 -16H6V16H-6Z M11 -2H15V3H11Z');dot(0,0,13);dot(0,0,10,bg);repeat(12,()=>dot(0,-8,.85));shape('M0 -6V0L5 3',ink,2.4);break;
   case 'cross':shape('M-3 -15H3V-7H12V-1H3V16H-3V-1H-12V-7H-3Z');break;
   case 'trex':
    shape('M-14 10L-11 -5L-6 -12L3 -13L14 -8L15 -1H-2L9 6L13 5L10 10L1 9L-5 5L-7 14Z');
    shape('M0 -1L3 2L5 -1L8 2L10 -1L13 2L14 -1Z',white);shape('M-7 -9L1 -7L-4 -5Z',bg);dot(10,-5,1.3,bg);break;
   case 'tigerFace':
    mirror(()=>dot(9,-9,5,'#ef9032'));dot(0,0,14,'#ff992c');
    mirror(()=>{shape('M3 -14L4 -6L7 -12M13 -6L7 -3L14 -2M14 1L7 3L12 6M2 -2L9 -1L4 1',dark);dot(3,6,4.8,white)});
    shape('M-2 -14L0 -5L2 -14M-4 3H4L0 7Z',dark);break;
   case 'england':case 'usa':
    c.fillStyle=white;c.fillRect(-14,-9,28,18);c.fillStyle=red;
    if(e==='england'){c.fillRect(-2,-9,4,18);c.fillRect(-14,-2,28,4)}
    else{for(let i=0;i<13;i+=2)c.fillRect(-14,-9+i*18/13,28,18/13);
     c.fillStyle='#204782';c.fillRect(-14,-9,12,9.7);
     for(let y=0;y<9;y++)for(let x=0;x<6-y%2;x++)dot(-13+x*2+y%2,-8.3+y*1.04,.44,white)}
    break;
   case 'drop':shape('M0 -16C-3 -10 -12 -2 -11 5C-10 18 10 18 11 5C12 -2 4 -10 0 -16');shape('M-7 3Q-7 8 -3 10',bg,2);break;
   case 'waves':for(let i=-1;i<=1;i++){c.save();c.translate(0,i*7);shape('M-14 1Q-10 -4 -5 0T5 0T14 0',ink,3);c.restore()}break;
   case 'storm':dot(-9,-3,6);dot(-1,-7,8);dot(8,-4,7);shape('M-10 -4H10V3H-10Z');shape('M-1 1H6L1 7H5L-5 16L-2 9H-6Z',gold);break;
   case 'jadeWyrm':
    shape('M-9 -8C-19 0 -6 4 4 2C18 -1 13 14 0 12Q-9 11 -13 5Q-2 11 6 7Q7 6 -3 7Q-20 6 -12 -9Z','#43c595');
    shape('M-6 -6L-10 -15L-4 -11L-2 -16L1 -10M1 -8L8 -14L6 -8Z',gold);
    shape('M-12 -5L-6 -11L3 -10L6 -7L14 -7L12 -3L4 -2L-3 -4L-9 0Z','#36b985');dot(1,-7,1.5,gold);
    shape('M10 -4Q16 -1 16 3M-5 3Q-14 1 -10 -4',gold,1.3);break;
   case 'kame':dot(0,0,16,dark);dot(0,0,14,white);glyph('亀',dark,23);break;
   case 'thumb':glyph('👍',ink,27);break;
   case 'sleigh':shape('M-15 -6L-9 -6L-6 -2H7L14 -6L10 5H-10Z',red);
    shape('M-14 -6L-9 -6L-6 -2H7L14 -6M-11 10H10Q15 10 14 5M-6 5V10M6 5V10',gold,2);shape('M-7 -4V-11H1V-4Z',gold);shape('M-3 -12V-4',red,1.4);break;
   case 'devil':shape('M-14 -14L-3 -8H3L14 -14L12 2H-12Z','#ae5de7');dot(0,1,13,'#ae5de7');shape('M-10 -5L-2 -1L-7 1M10 -5L2 -1L7 1M-9 4Q0 15 9 4Q0 8 -9 4',dark);break;
   case 'pirate':dot(0,-3,12);shape('M-8 4H8V13H-8Z');dot(-5,-3,3,bg);dot(5,-3,4.6,bg);shape('M-10 -10L11 -1M-3 9V14M3 9V14',bg,2);shape('M0 1L-2 5H2Z',bg);break;
   case 'axe':shape('M-10 13L7 -14',ink,4);shape('M0 -12L8 -10L15 -3Q12 5 5 6L-1 -4L-7 -7Z');shape('M6 3L12 -3',bg,1.3);break;

   case 'wingFoot':
    shape('M-4 -13H4L3 1L12 6Q16 10 10 11H-7Q-10 8 -6 3Z');
    shape('M-2 3L-11 0L-5 -1L-13 -4L-6 -4L-16 -10L-5 -9L0 -5Z',gold);shape('M-5 7H7',bg,1.5);break;
   case 'knives':repeat(8,()=>{shape('M-2 -6H2L0 -16L-2 -11Z');shape('M-2 -6H2M0 -6V-3',ink,1.4)});break;
   case 'thorns':repeat(12,()=>{shape('M-4 -11L3 -16L1 -11L5 -9L0 -10L-2 -6L-2 -10Z');shape('M-4 -10L4 -12',ink,1.8)});break;
   case 'charging':
    shape('M-14 -6Q-8 -12 -2 -8L3 -10L9 -5L10 1L15 7L10 11L4 7L-2 4L6 13L2 13L-6 5L-14 9L-8 0Z');
    shape('M7 -3Q15 1 16 -6Q17 3 11 4M4 -1Q0 3 -6 -1Q-2 6 7 4Z',gold);dot(10,5,1,bg);break;
   case 'horse':
    shape('M-13 12L-8 3L-14 5L-10 -2L-14 0Q-9 -12 0 -11L2 -16L5 -11L9 -12L9 -6L15 3L11 7L3 3L-1 2L4 14Z');dot(6,-5,1.5,bg);shape('M-9 8Q-7 -3 -1 -7',bg,1.6);break;
   case 'rearHorse':
    shape('M-15 10Q-16 -3 -9 -3L-5 -7L-2 -13L1 -16L3 -12L11 -9L9 -5L3 -7L4 -2L11 -3L15 3L12 4L9 0L5 2L10 4L10 9L7 8L7 6L0 4L-4 8L0 15H-4L-9 8L-10 15H-14L-11 4L-9 1Z');dot(3,-10,1,bg);break;
   case 'piranha':shape('M-10 -3L-16 -9V9L-10 4Q-1 14 11 8L15 3L5 2L14 -2Q9 -10 2 -9L-5 -14L-4 -8Z');dot(6,-4,1.7,bg);shape('M-1 -5Q-5 0 -1 6',bg,1.6);shape('M6 3L8 0L10 3L12 0L14 3Z',white);break;
   case 'fist':shape('M-12 -8L-9 -12L9 -12L13 -8V2L8 8V14H-7V9L-13 3Z');shape('M-6 -12V-4M0 -12V-4M6 -12V-4M-12 -2H3Q4 2 -4 3M4 -2H13',bg,1.7);break;
   case 'trophy':shape('M-9 -13H9Q10 0 2 5V9L9 11V14H-9V11L-2 9V5Q-10 0 -9 -13Z');mirror(()=>shape('M8 -9H15Q14 0 6 0',ink,2.3));shape('M-5 -10V-5L-3 -2',bg,1.6);break;
   case 'gold':shape('M-12 -13H-4L2 -4L-4 1Z',red);shape('M12 -13H4L-2 -4L4 1Z','#3b77df');dot(0,5,11,'#ae690d');dot(0,5,9.5,gold);shape('M-3 2L1 -1V10M-3 10H4','#905416',2.6);break;
   case 'note':shape('M-9 8V-9L11 -14V4H8V-7L-6 -4V8Z');dot(-11,8,4.6);dot(6,5,4.6);break;
  }
  c.restore();return true;
 };
})();