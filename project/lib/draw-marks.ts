// SPDX-License-Identifier: AGPL-3.0-or-later
import type {Annotation} from './model';
import {reactionGlyphs} from './marks';
import {trimSymbol} from './symbol-text';
import {restore} from './anchor';

const ink = {ochre:'#a37512',moss:'#60833a',fjord:'#3d7796',clay:'#ad604b'};
const ns='http://www.w3.org/2000/svg';
type Stroke={row:Annotation; from:Range; to?:Range; reactions:string[]};
export function markLayer(root:ShadowRoot){
  const svg=document.createElementNS(ns,'svg');
  svg.classList.add('gari-strokes');
  svg.setAttribute('aria-hidden','true');
  const glyphHost=document.createElement('div');
  glyphHost.className='symbol-layer';
  glyphHost.setAttribute('aria-hidden','true');
  // Custom glyphs belong to the user. Keep them, their meanings, and all IDs
  // out of the page-accessible tree. The public SVG contains only geometry.
  const glyphs=glyphHost.attachShadow({mode:'closed'});
  let strokes:Stroke[]=[];
  let pending=0;
  function draw(){
    pending=0;
    svg.replaceChildren();
    glyphs.replaceChildren();
    const used=new Map<number,number>();
    for(const {row,from,to,reactions} of strokes){
      const rects=Array.from(from.getClientRects()).filter(r=>r.width>0&&r.height>0);
      if(!rects.length)continue;
      const color=ink[row.color];
      function shape(name:string,props:Record<string,string|number>){
        const element=document.createElementNS(ns,name);
        for(const [key,value] of Object.entries(props))element.setAttribute(key,String(value));
        element.setAttribute('class',row.mark!);
        element.setAttribute('stroke',color);
        svg.append(element);
      }
      if (reactions.length) {
        const r = rects[0]!;
        if (r.bottom < 0 || r.top > innerHeight) continue;
        const line = Math.round(r.top);
        const offset = (used.get(line) ?? 0) * 26;
        const onLeft = r.left >= innerWidth - r.right;
        const room = (onLeft ? r.left : innerWidth - r.right) - offset - 6;
        // The full set stays in the panel. Show the first two reactions and
        // a count where the margin permits, without obscuring the passage.
        if (room < 22) continue;
        const shown = room >= 62 || (reactions.length === 2 && room >= 42) ? 2 : 1;
        const more = reactions.length - shown;
        const count = more > 0 && room >= shown * 20 + 22 ? '+' + more : '';
        const icons = reactions.slice(0, shown);
        const width = 20 * (icons.length + Number(!!count)) + 2;
        used.set(line, Math.ceil((offset + width) / 26));
        const left = onLeft ? r.left - offset - width - 5 : r.right + offset + 5;
        const group = document.createElement('span');
        group.style.cssText = 'position:fixed;pointer-events:none;white-space:nowrap;text-align:center;font:15px/21px sans-serif;left:' + left + 'px;top:' + r.top + 'px;width:' + width + 'px';
        group.textContent = icons.join('');
        if (count) {
          const rest = document.createElement('small');
          rest.textContent = count;
          rest.style.cssText = 'margin-left:2px;font-size:11px;font-weight:bold;color:' + color;
          group.append(rest);
        }
        glyphs.append(group);
      } else if(row.mark==='symbol'){
        const r=rects[0]!;
        if(r.bottom<0||r.top>innerHeight)continue;
        const line=Math.round(r.top);
        const offset=used.get(line)??0;
        used.set(line,offset+1);
        const glyph=document.createElement('span');
        glyph.textContent=trimSymbol(row.symbol||'?');
        const left=r.left>30+offset*26?r.left-30-offset*26:Math.min(innerWidth-26,r.right+6+offset*26);
        glyph.style.cssText='position:fixed;pointer-events:none;white-space:nowrap;text-align:center;width:25px;font:700 21px/25px GariNunito,sans-serif;color:'+color+';left:'+left+'px;top:'+r.top+'px';
        glyphs.append(glyph);
      } else if(row.mark==='arrow'&&to){
        const a=rects[0]!,b=to.getClientRects()[0];
        if(!b)continue;
        const left=Math.min(a.left,b.left)>40;
        const direction=left?-1:1;
        const x1=left?a.left-4:a.right+4,x2=left?b.left-4:b.right+4;
        const y1=a.top+a.height/2,y2=b.top+b.height/2;
        const bend=left?Math.max(6,Math.min(x1,x2)-38):Math.min(innerWidth-6,Math.max(x1,x2)+38);
        shape('path',{d:`M ${x1} ${y1} C ${bend} ${y1}, ${bend} ${y2}, ${x2} ${y2} m ${direction*8} -5 l ${-direction*8} 5 l ${direction*8} 5`});
      } else for(const r of rects){
        if(r.bottom<0||r.top>innerHeight)continue;
        if(row.mark==='underline')shape('line',{x1:r.left,y1:r.bottom+1,x2:r.right,y2:r.bottom+1});
        if(row.mark==='box')shape('rect',{x:r.left-2,y:r.top-1,width:r.width+4,height:r.height+2,rx:2});
        if(row.mark==='circle'){
          const padding=Math.min(12,r.height*.42);
          shape('rect',{x:r.left-padding,y:r.top-3,width:r.width+2*padding,height:r.height+6,rx:r.height,ry:r.height});
        }
      }
    }
  }
  function schedule(){if(strokes.length&&!pending)pending=requestAnimationFrame(draw)}
  window.addEventListener('resize',schedule);
  document.addEventListener('scroll',schedule,{capture:true,passive:true});
  new ResizeObserver(schedule).observe(document.body);
  document.fonts?.addEventListener('loadingdone',schedule);
  return (rows:Annotation[],ranges:Map<string,Range>,visible:boolean)=>{
    strokes=[];
    for(const row of rows){
      const from=ranges.get(row.id);
      if (!from) continue;
      const simple = !row.mark || row.mark === 'highlight';
      const reactions = simple ? reactionGlyphs(row) : [];
      if (simple && !reactions.length) continue;
      const to=row.destination?restore(document.body,row.destination):undefined;
      if(row.mark==='arrow'&&!to){ranges.delete(row.id);continue}
      if(visible)strokes.push({row,from,to:to||undefined,reactions});
    }
    if(pending)cancelAnimationFrame(pending);
    if(strokes.length&&!svg.isConnected)root.append(svg,glyphHost);
    if(!strokes.length){svg.remove();glyphHost.remove()}
    draw();
  };
}
