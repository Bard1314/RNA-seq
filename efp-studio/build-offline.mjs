import {readFileSync,writeFileSync} from 'node:fs';
const asset = name => new URL('dist/'+name,import.meta.url);
let page=readFileSync(asset('index.html'),'utf8');
page=page.replace(/<link rel="stylesheet" href="([\w.-]+\.css)">/g,(_,file)=>'<style>\n'+readFileSync(asset(file),'utf8')+'\n</style>');
page=page.replace(/<script src="([\w.-]+\.js)"><\/script>/g,(_,file)=>'<script>\n'+readFileSync(asset(file),'utf8').replace(/<\/script/gi,'<\\/script')+'\n</script>');
page=page.replace('href="efp-demo.zip"','href="data:application/zip;base64,'+readFileSync(asset('efp-demo.zip')).toString('base64')+'"');
page=page.replace('href="efp-offline.html"','href=""');
writeFileSync(asset('efp-offline.html'),page);
