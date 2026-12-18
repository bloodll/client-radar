"""Compare the same Overture IDs in two earlier releases. Do not equate release with opening."""
import argparse
from datetime import date
import json
from pathlib import Path
from collections import Counter
import re
from quality import identifiers, site_risk
from curate import json_lines


def compare(folder,older,previous,previous_date):
    import pyarrow.parquet as pq
    folder=Path(folder)
    release=json.loads((folder/'release.json').read_text())['release']
    if previous_date>=release:raise ValueError('Expected two earlier snapshots')
    ids={r[0]:identifiers(r[6]) for r in json_lines(folder/'candidates.jsonl.gz')}
    matches=[{},{}]
    prior_sites=set()
    seen_links=set()
    for i,base in enumerate((older,previous)):
        files=sorted(p for p in Path(base).rglob('*') if p.suffix in ('.pq','.parquet'))
        if not files:raise ValueError('Missing prior snapshot')
        for path in files:
            parts=pq.ParquetFile(path)
            for batch in parts.iter_batches(columns=['id','phones','emails','websites','operating_status'],batch_size=20000):
                for item in batch.to_pylist():
                    key='ov/'+item['id']
                    t={'phone':';'.join(item['phones'] or []),'email':';'.join(item['emails'] or []),
                       'website':';'.join(item['websites'] or [])}
                    if key not in ids and not any(t.values()):continue
                    links=identifiers(t)
                    seen_links.update(links)
                    if key not in ids:continue
                    if site_risk(t) or item['operating_status'] not in (None,'open'):prior_sites.add(key)
                    matches[i][key]=links
        if len(matches[i])<len(ids)*.4:raise ValueError('Incomplete prior release')
        print('Matched',len(matches[i]),'of',len(ids),flush=True)
    changes={}
    before,month=matches
    for key,links in ids.items():
        if not links or key in prior_sites:continue
        if key not in before and key not in month and links.isdisjoint(seen_links):
            changes[key]=[release,'new']
        elif key in month and links-month[key]:
            changes[key]=[release,'changed']
        elif key in before and key in month and (month[key]-before[key])&links:
            changes[key]=[previous_date,'changed']
    result={'changes':changes,'priorSites':sorted(prior_sites)}
    (folder/'comparison.json').write_text(json.dumps(result,separators=(',',':')))
    print('Earlier website, domain or closure',len(prior_sites),'observed changes',Counter(c[1] for c in changes.values()))


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('folder')
    parser.add_argument('--older',required=True)
    parser.add_argument('--previous',required=True)
    parser.add_argument('--previous-date',required=True,type=date.fromisoformat)
    args=parser.parse_args()
    compare(args.folder,args.older,args.previous,args.previous_date.isoformat())
