import {mountAll,unmountAll} from './assets/moments/moments.js';
import {refresh} from './assets/motion/motion.js';
let mounted;
window.mountHomeMotion=()=>{
  if(mounted)unmountAll(mounted);
  mounted=document.querySelector('.hero');
  if(mounted){mountAll(mounted);refresh();}
};
window.mountHomeMotion();
