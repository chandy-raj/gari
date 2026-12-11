// SPDX-License-Identifier: AGPL-3.0-or-later
import { test, expect } from 'vitest';
import { imageSize, pixelBox } from '../lib/image-clip';
const box={x:4.2,y:6.4,width:60.5,height:48.2,viewportWidth:150,viewportHeight:100};
test('Retina crops round inwards and keep large images proportional',()=>{
  expect(pixelBox(box,300,200)).toEqual({left:9,top:13,width:120,height:96});
  expect(imageSize(4000,3000)).toEqual({width:1024,height:768});
  expect(imageSize(20,40)).toEqual({width:20,height:40});
});
test('the image must fit the unchanged visible window',()=>{
  for(const patch of [{x:-1},{y:NaN},{height:100},{width:200},{width:0},{viewportWidth:0}])
    expect(()=>pixelBox({...box,...patch},300,200)).toThrow();
  expect(()=>pixelBox(box,300,100)).toThrow();
});
