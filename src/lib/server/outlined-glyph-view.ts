import sharp from 'sharp';
import { findOutlinedLettering } from '../outlined-lettering';

type Image = { width: number; height: number; pixels: Buffer };
type Box = { x: number; y: number; width: number; height: number };

// 지울 영역에는 흰 테두리와 번짐도 들어간다. 재판독 자료에는 활자 몸통으로 확인한 화소만 넣는다.
export async function outlinedGlyphView(image: Image, box: Box): Promise<Buffer | null> {
  const margin = Math.max(10,Math.min(36,Math.ceil(Math.min(box.width,box.height)*.18)));
  const x = Math.max(0,box.x-margin), y = Math.max(0,box.y-margin);
  const width = Math.min(image.width,box.x+box.width+margin)-x;
  const height = Math.min(image.height,box.y+box.height+margin)-y;
  if (width<8 || height<8 || width*height>1_000_000) return null;
  const pixels = Buffer.allocUnsafe(width*height*3);
  for (let row=0;row<height;row++) {
    const start=((y+row)*image.width+x)*3;
    image.pixels.copy(pixels,row*width*3,start,start+width*3);
  }
  const found=findOutlinedLettering(pixels,width,height,3,undefined,undefined,true);
  if (!found) return null;
  // 별도 문구가 같은 크롭에 잡힌 경우에는 이미 확인한 후보와 겹치는지 먼저 본다.
  const ink=found.box;
  const intersection=Math.max(0,Math.min(box.x+box.width,x+ink.x+ink.width)-Math.max(box.x,x+ink.x)) *
    Math.max(0,Math.min(box.y+box.height,y+ink.y+ink.height)-Math.max(box.y,y+ink.y));
  if (intersection/(ink.width*ink.height+box.width*box.height-intersection)<.52) return null;
  const pad=Math.max(5,Math.ceil(Math.min(ink.width,ink.height)*.09));
  const w=ink.width+2*pad, h=ink.height+2*pad;
  const glyph=Buffer.alloc(w*h,255);
  for (let row=0;row<ink.height;row++) for (let col=0;col<ink.width;col++) {
    if (found.mask[(ink.y+row)*width+ink.x+col]) glyph[(pad+row)*w+pad+col]=0;
  }
  return sharp(glyph,{raw:{width:w,height:h,channels:1}})
    .resize(600,600,{fit:'inside'}).png().toBuffer();
}
