// SPDX-License-Identifier: AGPL-3.0-or-later
// The content script reads a directly accessible image at its natural size.
// A protected image can only use the visible area authorized by the menu click.
export type ImageBox = {
  x:number; y:number; width:number; height:number; viewportWidth:number; viewportHeight:number;
};
export const imageHelp = 'Open the image in a new tab, then choose Gari → Save image.';
export const imageChanged = 'The image changed. Right-click it again.';

export function imageSize(width:number,height:number) {
  const scale=Math.min(1,1024/Math.max(width,height));
  return {width:Math.max(1,Math.round(width*scale)),height:Math.max(1,Math.round(height*scale))};
}

export function readImage(image:HTMLImageElement) {
  if (!image.naturalWidth || !image.naturalHeight) throw Error('Wait for the image to load, then try again.');
  const canvas=document.createElement('canvas');
  Object.assign(canvas,imageSize(image.naturalWidth,image.naturalHeight));
  const ctx=canvas.getContext('2d');
  if (!ctx) throw Error(imageHelp);
  ctx.drawImage(image,0,0,canvas.width,canvas.height);
  try {
    return canvas.toDataURL('image/png');
  } catch (error) {
    if (error instanceof DOMException && error.name==='SecurityError') return undefined;
    throw error;
  }
}

export function visibleImageBox(image:HTMLImageElement):ImageBox {
  const r=image.getBoundingClientRect();
  const root=image.getRootNode();
  if (!image.isConnected || document.hidden || !(root instanceof Document || root instanceof ShadowRoot) ||
      (window.visualViewport?.scale??1)!==1 || !image.checkVisibility({opacityProperty:true,visibilityProperty:true})) throw Error(imageHelp);
  const style=getComputedStyle(image);
  const sx=r.width/image.offsetWidth, sy=r.height/image.offsetHeight;
  const px=(value:string)=>parseFloat(value)||0;
  const x=r.left+(px(style.borderLeftWidth)+px(style.paddingLeft))*sx;
  const y=r.top+(px(style.borderTopWidth)+px(style.paddingTop))*sy;
  const width=r.right-x-(px(style.borderRightWidth)+px(style.paddingRight))*sx;
  const height=r.bottom-y-(px(style.borderBottomWidth)+px(style.paddingBottom))*sy;
  if (![x,y,width,height].every(Number.isFinite) || x<0 || y<0 || width<1 || height<1 ||
      x+width>innerWidth || y+height>innerHeight) throw Error(imageHelp);
  // Reject covered or clipped targets instead of saving neighboring page content.
  for (const u of [.08,.25,.5,.75,.92]) for (const v of [.08,.25,.5,.75,.92]) {
    const pointX=x+u*width, pointY=y+v*height;
    if (root.elementFromPoint(pointX,pointY)!==image) throw Error(imageHelp);
    if (root instanceof ShadowRoot && document.elementFromPoint(pointX,pointY)!==root.host) throw Error(imageHelp);
  }
  return {x,y,width,height,viewportWidth:innerWidth,viewportHeight:innerHeight};
}

// Convert CSS coordinates to screenshot pixels, including zoom and Retina scaling.
// Inset fractional edges so adjacent pixels never enter the saved rectangle.
export function pixelBox(box:ImageBox,w:number,h:number) {
  const {x,y,width,height,viewportWidth,viewportHeight}=box;
  if (![x,y,width,height,viewportWidth,viewportHeight,w,h].every(Number.isFinite) ||
      !(viewportWidth>0 && viewportHeight>0 && w>0 && h>0 && x>=0 && y>=0 && width>0 && height>0 &&
        x+width<=viewportWidth && y+height<=viewportHeight)) throw Error(imageChanged);
  const sx=w/viewportWidth, sy=h/viewportHeight;
  if (Math.abs(sx-sy)>2/Math.min(viewportWidth,viewportHeight)) throw Error(imageChanged);
  const left=Math.ceil(x*sx), top=Math.ceil(y*sy);
  const right=Math.floor((x+width)*sx), bottom=Math.floor((y+height)*sy);
  if (right<=left || bottom<=top || right>w || bottom>h) throw Error(imageChanged);
  return {left,top,width:right-left,height:bottom-top};
}
