import {readFileSync,readdirSync,existsSync,writeFileSync} from "node:fs";
import {join,resolve,dirname} from "node:path";
const read=file=>readFileSync(file,"utf8");
const pkg=JSON.parse(read("package.json"));
const esc=text=>String(text).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
const packages=new Map();
function collect(name,from=process.cwd(),deep=true) {
  let dir=from;
  while(!existsSync(join(dir,"node_modules",name,"package.json"))) {
    if (dir===dirname(dir)) throw new Error("Missing package "+name);
    dir=dirname(dir);
  }
  const root=resolve(dir,"node_modules",name);
  const info=JSON.parse(read(join(root,"package.json")));
  const id=name+"@"+info.version;
  if(packages.has(id)) return;
  const notices=readdirSync(root,{withFileTypes:true}).filter(file=>file.isFile() &&
    /^(licen[sc]e|copying|notice|ofl)([.-].*)?$/i.test(file.name)).map(file=>read(join(root,file.name)));
  if(name==="tesseract.js") notices.push(read(join(root,"dist/worker.min.js.LICENSE.txt")));
  packages.set(id,{name,version:info.version,license:info.license?.type||info.license||"See package",notices});
  if(deep) for (const dep of Object.keys(info.dependencies||{})) collect(dep,root);
}
for (const name of Object.keys(pkg.dependencies)) collect(name);
for (const name of Object.keys(pkg.devDependencies)) collect(name,process.cwd(),false);
const list=[...packages.values()].sort((a,b)=>a.name.localeCompare(b.name));
const entries=list.map(({name,version,license,notices})=>
  `<details><summary>${esc(name)} · ${esc(version)} · ${esc(license)}</summary>
  <a href="https://www.npmjs.com/package/${encodeURI(name)}/v/${encodeURIComponent(version)}">Package and source</a>
  ${notices.map(text=>"<pre>"+esc(text)+"</pre>").join("")}</details>`).join("\n");
writeFileSync("dist/credits.html",read("public/credits.html").replace("<!--NOTICES-->",entries));
console.log("Credited",list.length,"packages");
