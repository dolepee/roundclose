"""RoundClose archive consistency, standard library, no network."""
import hashlib, json, re, sys
from pathlib import Path

def require(ok, message):
    if not ok:
        raise ValueError(message)

def verify(raw):
    require(hashlib.sha256(raw).hexdigest() == 'b5320b2f9427970a267da6b2142f1c62b18686616c62b780b4c704216f382a99', 'snapshot fingerprint mismatch')
    p = json.loads(raw)
    require(p['network'] == 'Stellar Testnet' and p['asset'] == 'RCUSD' and p['unitScale'] == 7, 'wrong asset or network')
    rows = p['receipts']
    require(len(rows) == 30 and len({r['hash'] for r in rows}) == 30 and all(re.fullmatch('[a-f0-9]{64}', r['hash']) for r in rows), 'receipt inventory mismatch')
    fund, fixed, votes, credits = ([r for r in rows if r['kind'] == k] for k in ['fund','fixed','vote','credit'])
    require((len(fund),len(fixed),len(votes),len(credits)) == (1,15,2,12), 'wrong receipt counts')
    votes.sort(key=lambda r:r['ledger'])
    require({r['reviewer'] for r in votes} == {'reviewer-1','reviewer-2'}, 'reviewer aliases not distinct')
    base = list(map(int, p['baseUnits']))
    slots = set(range(1,17)) - {p['disputedSlot']}
    require({r['slot'] for r in fixed} == slots and len({r['slot'] for r in credits}) == 12 and {r['slot'] for r in credits} <= slots, 'recipient slots mismatch')
    require(all(int(r['units']) == base[r['slot']-1] for r in fixed), 'fixed term mismatch')
    require(fund[0]['ledger'] < min(r['ledger'] for r in fixed) and max(r['ledger'] for r in fixed) < votes[0]['ledger'] < votes[1]['ledger'] < min(r['ledger'] for r in credits), 'receipt order mismatch')
    pool = int(fund[0]['units'])
    total = lambda group: sum(int(r['units']) for r in group)
    require(sum(base) == pool == 500000000 and total(fixed) == 485853100 and total(credits) == base[p['disputedSlot']-1] == int(votes[0]['heldAfterFirst']) == 14146900 and pool-total(fixed)-total(credits) == 0, 'payout arithmetic mismatch')
    print('Offline consistency PASS: 15 fixed awards, 2 reviewer aliases, 12 credits; 50 test RCUSD paid, zero unexplained residual.')

if __name__ == '__main__':
    try:
        verify(Path(sys.argv[1] if len(sys.argv)>1 else 'proof.json').read_bytes())
    except (ValueError, KeyError, TypeError, OSError) as exc:
        print('FAIL:', exc, file=sys.stderr)
        raise SystemExit(1)
