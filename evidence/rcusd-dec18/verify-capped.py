"""Re-derive the archived issued-test-token cap vector. Standard library only."""
import hashlib
import json
import sys
from fractions import Fraction
from pathlib import Path

PIN = "b5320b2f9427970a267da6b2142f1c62b18686616c62b780b4c704216f382a99"
CAP = 50_000_000  # 5 test RCUSD, 10^-7 units; archived policy
EXPECTED = [0, 0, 0, 120700, 2230665, 2203115, 2101994, 1993208,
            1208821, 907451, 806948, 732097, 0, 643930, 631158, 566813]


def verify(raw):
    if hashlib.sha256(raw).hexdigest() != PIN:
        raise ValueError("unexpected projection digest")
    p = json.loads(raw)
    if (p["network"], p["asset"], p["unitScale"]) != ("Stellar Testnet", "RCUSD", 7):
        raise ValueError("wrong historical asset")
    base = list(map(int, p["baseUnits"]))
    held = p["disputedSlot"] - 1
    if len(base) != 16 or held != 12 or sum(base) != 500_000_000:
        raise ValueError("wrong recorded policy")
    if any(b <= 0 or b > CAP for b in base):
        raise ValueError("invalid allocation")
    bonus = [0] * len(base)
    left = base[held]
    eligible = {i for i, b in enumerate(base) if i != held and b < CAP}
    while left:
        weight = sum(base[i] for i in eligible)
        if not weight:
            raise ValueError("insufficient cap headroom")
        exact = {i: Fraction(left * base[i], weight) for i in eligible}
        capped = [i for i in eligible if exact[i] >= CAP - base[i] - bonus[i]]
        if capped:
            for i in capped:
                amount = CAP - base[i] - bonus[i]
                bonus[i] += amount
                left -= amount
                eligible.remove(i)
            continue
        floors = {i: int(exact[i]) for i in eligible}
        remainder = left - sum(floors.values())
        order = sorted(eligible, key=lambda i: (-(exact[i] - floors[i]), i))
        if not 0 <= remainder <= len(order):
            raise ValueError("invalid largest remainder")
        for i in eligible:
            bonus[i] += floors[i] + (i in order[:remainder])
        left = 0
    observed = [0] * len(base)
    seen = set()
    for receipt in p["receipts"]:
        if receipt["kind"] != "credit":
            continue
        i = receipt["slot"] - 1
        if i in seen or not 0 <= i < len(base) or i == held:
            raise ValueError("unexpected bonus slot")
        seen.add(i)
        observed[i] = int(receipt["units"])
    if bonus != observed or bonus != EXPECTED or len(seen) != 12:
        raise ValueError("archived redistribution differs from calculated vector")
    if sum(bonus) != base[held] or any(base[i] + bonus[i] > CAP for i in range(len(base))):
        raise ValueError("unreconciled cap allocation")
    if not (base[3] < CAP and base[3] + bonus[3] == CAP):
        raise ValueError("expected cap did not bind")
    return bonus


if __name__ == "__main__":
    try:
        vector = verify(Path(sys.argv[1] if len(sys.argv) > 1 else "proof.json").read_bytes())
    except (ValueError, KeyError, TypeError, OSError) as exc:
        print("FAIL:", exc, file=sys.stderr)
        raise SystemExit(1)
    print("Offline capped redistribution PASS: 16 exact slots; 12 positive credits; 1 new cap-bound allocation; 1.41469 test RCUSD.")
    print("Recorded vector (10^-7 RCUSD):", vector)
