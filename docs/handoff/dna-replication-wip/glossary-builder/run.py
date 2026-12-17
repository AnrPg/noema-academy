import sys, json, glob, importlib
sys.path.insert(0,'/tmp/work/gl')
import glb
for m in sys.argv[2:]: importlib.import_module(m)
pr=[]; out=glb.build(pr)
pr=[p for p in pr if 'missing' not in p]
print(len(out),'cards'); print('\n'.join(pr))
json.dump({"entries":out},open(sys.argv[1]+'/glossary.json','w'),ensure_ascii=False,indent=1)
