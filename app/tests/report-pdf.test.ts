import {expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {createReportPdf} from '../src/reportPdf';
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs';
const font=new Uint8Array(readFileSync('public/fonts/report-manrope.ttf'));
const metrics=JSON.parse(readFileSync('public/fonts/report-manrope.json','utf8'));
// pdfjs reads the generated file back, so the test needs no poppler on the host.
it('PDF has readable Cyrillic and Kazakh, paginates long notes and preserves Unicode text',async()=>{
 const text='Блинов Александр, настроение и сон. Ә Ғ Қ Ң Ө Ұ Ү Һ І. (скобки) \\ заметка 😊';
 const pdf=createReportPdf({name:'Блинов Александр',start:'2026-09-24',end:'2026-10-07',blocks:[{text:'Что хочется обсудить',kind:'heading'},...Array.from({length:40},(_,i)=>({text:`Запись ${i}: ${text} `+('Длинная заметка о состоянии. '.repeat(8))})),{text:'Последняя запись без потерь'}]},font,metrics);
 expect(Buffer.from(pdf.subarray(0,8)).toString()).toBe('%PDF-1.7');
 const document=await getDocument({data:pdf.slice()}).promise;
 expect(document.numPages).toBeGreaterThan(1);expect(document.numPages).toBeLessThan(10);
 let extracted='';
 for(let pageNumber=1;pageNumber<=document.numPages;pageNumber++){
  const page=await document.getPage(pageNumber);const viewport=page.getViewport({scale:1});
  expect(viewport.width).toBe(595);expect(viewport.height).toBe(842);
  const content=await page.getTextContent();extracted+=content.items.map(item=>'str'in item?item.str:'').join(' ')+'\n';
 }
 expect(extracted).toContain('Блинов Александр');expect(extracted).toContain('Ә Ғ Қ Ң Ө Ұ Ү Һ І');expect(extracted).toContain('😊');expect(extracted).toContain('Последняя запись без потерь');expect(extracted).toContain('Запись 39');
});
it('PDF wraps long unbroken strings without exceeding the printable width',()=>{
 const pdf=createReportPdf({name:'Пациент',start:'2026-10-01',end:'2026-10-07',blocks:[{text:'я'.repeat(1800)}]},font,metrics);
 const source=Buffer.from(pdf).toString('latin1');expect(source.match(/ Tj ET/g)!.length).toBeGreaterThan(20);
 const widths=new Map([...source.matchAll(/(\d+) \[(\d+)\]/g)].map(m=>[Number(m[1]),Number(m[2])]));
 for(const line of source.matchAll(/\/F1 ([\d.]+) Tf[^\n]*?<([0-9A-F]+)> Tj/g)){const ids=line[2].match(/.{4}/g)!;const width=ids.reduce((sum:number,id:string)=>sum+(widths.get(parseInt(id,16))??600),0)*Number(line[1])/1000;expect(width).toBeLessThanOrEqual(499.01);}
});
