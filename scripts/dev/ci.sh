curl -s "https://api.github.com/repos/illegaltrac/SecondBrain/actions/runs?per_page=4" | python -c "
import sys,json
for r in json.load(sys.stdin)['workflow_runs']: print(r['id'],r['name'],r['head_branch'],r['conclusion'] or r['status'],r['display_title'][:30])"
