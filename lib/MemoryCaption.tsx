// SPDX-License-Identifier: AGPL-3.0-or-later
import { validMemory, type MemoryImage } from './memory-data';

export function MemoryCaption({ image }: { image: MemoryImage }) {
  if (!validMemory(image)) return null;
  const external=image.kind==='openverse';
  const size = external ? 42 : 27;
  return (
    <figure style={{display:'flex',alignItems:'center',gap:'7px',margin:'6px 0',overflowWrap:'anywhere'}}>
      <img src={image.data} width={size} height={size}
        style={{height:size+'px',width:size+'px',borderRadius:'5px',objectFit:'contain',flexShrink:0,margin:0}}
        alt={image.title}/>
      <figcaption style={{fontSize:'12px',lineHeight:1.4,color:'var(--muted)'}}>
        {image.title}
        {external&&<><br/>{image.creator} · {image.license} · <a href={image.source} target="_blank"
          rel="noopener noreferrer" style={{color:'inherit',textDecoration:'underline'}}>Source</a></>}
      </figcaption>
    </figure>
  );
}
