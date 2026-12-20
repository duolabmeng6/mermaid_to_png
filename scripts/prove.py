"""Check negated verification conditions for the models in docs/verification.md."""
from z3 import And, Bools, Concat, If, Ints, Length, Not, Or, Reals, Solver, Strings, SubString, sat, unsat


def prove(name, assumptions, claim):
    solver = Solver()
    solver.set(timeout=10000)
    solver.add(*assumptions, Not(claim))
    status = solver.check()
    print(name, status)
    if status != unsat:
        raise RuntimeError(solver.model() if str(status) == "sat" else solver.reason_unknown())


# indexFlowchartNodes and getFlowchartEdgeFromDomId. States 0, 1, 2 mean
# no match, one match, or ambiguous. Ambiguity is absorbing.
def cap(n):
    return If(n > 1, 2, n)


total, left, right = Ints("total left right")
state = cap(total)
step = If(Or(left == 0, right == 0), state,
          If(Or(state != 0, left > 1, right > 1), 2, 1))
prove("edge base", [], cap(0) == 0)
prove("edge induction", [total >= 0, left >= 0, right >= 0],
      step == cap(total + left * right))

# UTF-16 code units represented by independent symbols. The inserted string
# is already normalized to the target line ending.
prefix, body, suffix = Strings("prefix body suffix")
joined = Concat(prefix, body, suffix)
prove("block isolation", [], And(
    SubString(joined, 0, Length(prefix)) == prefix,
    SubString(joined, Length(prefix), Length(body)) == body,
    SubString(joined, Length(prefix) + Length(body), Length(suffix)) == suffix))

# Queue commits guarded by revision equality, starting with shown <= current.
shown, job, current = Ints("shown job current")
result = If(job == current, job, shown)
prove("preview commit", [0 <= shown, shown <= current, 0 <= job, job <= current],
      And(shown <= result, result <= current, Or(job == current, result == shown)))

# Canvas dimensions after rounding. Maximum area at a fixed width w.
w, h = Ints("w h")
valid = And(w <= 16384, h <= 16384, w*h <= 64000000)
prove("canvas bound", [w > 0, h > 0, valid], And(w*h < 2**53, w+h <= 32768))
used, size = Ints("used size")
budget = 200 * 1024 * 1024
after = If(used + size > budget, used, used + size)
prove("ZIP payload induction", [0 <= used, used <= budget, size >= 0],
      And(used <= after, after <= budget))

# For an arbitrary ID, membership in the two collections is exclusive.
# The selected ID is present in the source. New IDs are assumed fresh.
live, trashed, selected, fresh = Bools('live trashed selected fresh')
exclusive = Not(And(live, trashed))
for op, source, target in [('delete', live, trashed), ('restore', trashed, live)]:
    prove(op + ' membership', [exclusive, Or(Not(selected), source)],
          Not(And(And(source, Not(selected)), Or(target, selected))))
prove('create membership', [exclusive, Or(Not(fresh), And(Not(live), Not(trashed)))],
      Not(And(Or(live, fresh), trashed)))

n, t, i = Ints('n t i')
counts = [n >= 1, t >= 0]
remaining = If(n == 1, 1, n - 1)
neighbor = If(i < remaining, i, remaining - 1)
prove('delete and select', counts + [0 <= i, i < n],
      And(remaining >= 1, 0 <= neighbor, neighbor < remaining,
          remaining + (t + 1) == n + t + If(n == 1, 1, 0)))
prove('restore and select', counts + [t > 0], And(t-1 >= 0, 0 <= n, n < n+1, (n+1) + (t-1) == n+t))

# Disjoint preorder intervals for two sibling subtrees. Move before target.
a, length, b = Ints('a length b')
position = If(b > a, b-length, b)
prove('subtree insertion', [0 < a, 0 < b, b < n, length > 0, a+length <= n,
                            Or(b < a, b >= a+length)],
      And(position > 0, position + length <= n))
# r is the number of deleted entries strictly between surviving i and j.
j, r, prior = Ints('j r prior')
prove('stable deletion', [0 <= i, i < j, j < n, 0 <= prior, prior <= i, 0 <= r, r < j-i],
      And(i-prior >= 0, i-prior < j-prior-r))

# Payload is an accounting estimate, excluding object overhead. Each eviction
# removes exactly one entry. A fitting item can always enter an empty cache.
limit, count, removed = Ints('limit count removed')
prove('LRU eviction', [0 <= removed, removed <= used, used <= limit, count > 0],
      And(0 <= used-removed, used-removed <= limit, 0 <= count-1, count-1 < count))
prove('LRU insertion', [0 <= used, used <= limit, 0 <= size, size <= limit,
                        0 <= count, count < 50, Or(count == 0, used+size <= limit),
                        Or(count != 0, used == 0)], And(count+1 <= 50, used+size <= limit))
small_w, small_h = Ints('small_w small_h')
prove('smaller raster', [valid, 0 < small_w, small_w <= w, 0 < small_h, small_h <= h],
      And(small_w <= 16384, small_h <= 16384, small_w*small_h <= 64000000))

# Nodes of a forest are appended by parent in each normalized rank. The
# prefix includes every preceding parent's outgoing edges. Adding a child
# changes the next rank, never the rank containing the selected parent.
prefix_count, degree, offset, later, gap = Ints('prefix_count degree offset later gap')
prove('siblings in edge order', [prefix_count >= 0, 0 <= i, i < j, j < degree],
      And(prefix_count + i < prefix_count + j, prefix_count + j < prefix_count + degree))
prove('disjoint branch intervals', [0 <= i, i < degree, gap >= 0, later >= 0,
                                    offset == prefix_count + degree + gap],
      prefix_count + i < offset + later)
# In mixed graphs the group receives its existing sorted slots. A strictly
# increasing sequence of integer slots separates every pair by at least the
# difference of their indices. Induction on j-i, including the base i=j.
first, last, following = Ints('first last following')
prove('slot induction', [i <= j, last >= first + (j-i), following > last],
      following >= first + (j+1-i))

# The mixed-graph sweep visits parents in updated order. All contributions
# of the left parent precede the right parent in each common rank, including
# their routing points. Slots are strictly increasing by slot induction above.
slot_l, slot_r, nth_l, nth_r = Ints('slot_l slot_r nth_l nth_r')
prove('propagate branch order',
      [0 <= i, i < degree, later >= 0, gap >= 0,
       nth_l == prefix_count + i, nth_r == prefix_count + degree + gap + later,
       slot_r >= slot_l + nth_r - nth_l], slot_l < slot_r)
# When reaching the first occurrence of a new endpoint in an ordered set,
# every earlier endpoint keeps its index. A parallel edge adds no entry.
seen, = Bools('seen')
prove('parallel edge deduplication', [0 <= i, i < n],
      And(i < If(seen, n, n+1), Or(seen, i < n), If(seen, n, n+1) <= n+1))

# A witness for the former independent ordering. Interpolate between node
# centers from the screenshot reproduction, in SVG coordinates. The real
# Mermaid paths are Beziers, so their geometry is tested in Chrome as well.
u, = Reals('u')
old = Solver()
old.add(0 < u, u < 1, (1-u)*70 + u*402 == (1-u)*410 + u*236)
if old.check() != sat:
    raise RuntimeError('expected a crossing of the former center lines')
print('previous branch crossing', sat, old.model()[u])

# With separate control-point bands, even independent curve parameters cannot
# cause an intersection. Apply this convex-combination step recursively in
# de Casteljau's algorithm (covers line, quadratic and cubic segments).
l0, l1, r0, r1, v, upper, lower = Reals('l0 l1 r0 r1 v upper lower')
prove('disjoint Bezier bands', [l0 <= upper, l1 <= upper, lower <= r0, lower <= r1,
      upper < lower, 0 <= u, u <= 1, 0 <= v, v <= 1],
      And((1-u)*l0 + u*l1 <= upper, lower <= (1-v)*r0 + v*r1,
          (1-u)*l0 + u*l1 < (1-v)*r0 + v*r1))

# A confirmed purge may only target a member of the trash. Both the backup
# and the new primary use the surviving trash set and preserve live entries.
purged = And(trashed, selected)
survives = Or(live, And(trashed, Not(selected)))
prove('purge in both snapshots', [exclusive],
      And(Not(And(purged, survives)), Or(survives, purged) == Or(live, trashed)))
# Both version checks precede publication, including a check after compression.
# This assumes no writer can intervene between the final read and publication.
before_write, after_backup, expected, replacement = Ints('before_write after_backup expected replacement')
published = If(And(before_write == expected, after_backup == expected), replacement, after_backup)
prove('preserve a detected concurrent update', [Or(before_write != expected, after_backup != expected)],
      published == after_backup)

# The active diagram either follows a unique match or falls back to a clamped
# index. A zero count uses index 0 as the empty-selection sentinel.
match, = Ints('match')
chosen = If(match >= 0, match, If(i < n, i, If(n > 0, n-1, 0)))
prove('diagram selection range', [n >= 0, i >= 0, -1 <= match, match < n],
      And(chosen >= 0, If(n == 0, chosen == 0, chosen < n), Or(match < 0, chosen == match)))
# A blur is committed before changing the active diagram. Two equal contents
# may share one cached SVG, but do not share a Markdown source interval.
end_old, start_new, end_new, change = Ints('end_old start_new end_new change')
prove('suffix interval after synchronous edit',
      [0 <= end_old, end_old <= start_new, start_new <= end_new, end_old+change >= 0],
      And(end_old+change <= start_new+change, end_new+change-(start_new+change) == end_new-start_new))

# Number gutter. scroll and height are real CSS pixels. q=floor(scroll / 24),
# c=ceil(height / 24). Include every line intersecting the visible viewport,
# even with fractional scroll and the actual 17px top padding.
scroll, height = Reals('scroll height')
q, c = Ints('q c')
skip = If(q > 0, q-1, 0)
row_y = 17 + 24*i - scroll
prove('gutter covers visible rows', [0 <= scroll, 0 < height, 24*q <= scroll, scroll < 24*(q+1),
      24*(c-1) < height, height <= 24*c, 0 <= i, i < n, row_y < height, row_y+24 > 0],
      And(0 <= skip, skip <= i, i < skip + c + 2))
# Indenting a nonempty selection inserts two spaces per affected row. A
# selection starting exactly at column 0 must still start at column 0.
row_start, sel_start, sel_end, affected = Ints('row_start sel_start sel_end affected')
shifted_start = If(sel_start == row_start, row_start, sel_start+2)
shifted_end = sel_end + 2*affected
prove('indent then outdent selection', [row_start >= 0, row_start <= sel_start,
      sel_start < sel_end, sel_end <= n, affected > 0],
      And(shifted_start < shifted_end, shifted_end <= n+2*affected,
          If(shifted_start == row_start, row_start, shifted_start-2) == sel_start,
          shifted_end-2*affected == sel_end))

# Zoom and scroll on one axis, ignoring scroll clamping, pixel rounding and
# any resize between measuring the new rectangle and changing scrollLeft/Top.
origin, size0, client, ratio = Reals('origin size0 client ratio')
correct = origin + size0*ratio - client
prove('zoom anchor after scroll', [size0 >= 1, 0 <= ratio, ratio <= 1],
      And(origin-correct + size0*ratio == client,
          origin-correct <= client, client <= origin-correct+size0))

# Outline keyboard actions: first child in a subtree and next/previous rows.
prove('outline navigation bounds', [n > 0, 0 <= i, i < n, 1 <= length, i+length <= n],
      And(0 <= If(i == 0, 0, i-1), If(i+1 < n, i+1, n-1) < n, Or(length == 1, i+1 < n)))

# Inline editing. The actual diagram surface can extend outside the visible
# scroller at explicit zoom levels. On each axis, stay four CSS pixels inside
# the surface. Preserve centering whenever there is space on both sides.
surface, extent, center = Reals('surface extent center')
ideal = center - extent/2
furthest = surface - extent - 4
clamped = If(ideal < 4, 4, If(ideal > furthest, furthest, ideal))
prove('bounded inline editor', [extent > 0, extent+8 <= surface, 4 <= center, center <= surface-4],
      And(4 <= clamped, clamped+extent <= surface-4, clamped <= center,
          center <= clamped+extent, Or(ideal < 4, ideal > furthest, clamped + extent/2 == center)))

# On one physical Tab press only the initial unmodified event is eligible.
# For its remaining auto-repeat events the SVG may already have been replaced.
repeat, mod, composing, confirm, focused, enabled, held = Bools(
    'repeat mod composing confirm focused enabled held')
guard = And(held, repeat, Not(mod), Not(composing), Not(confirm))
insert = If(Or(composing, confirm), False,
            If(Or(mod, repeat, guard), False, And(focused, enabled)))
prove('Tab input filter', [], And(
    insert == And(focused, enabled, Not(Or(mod, composing, confirm, repeat))),
    Or(Not(guard), Not(insert))))
# count summarizes a prefix of this one physical press. An initial keydown
# is the first event, so the induction step only sees repeats thereafter.
prove('Tab auto-repeat induction', [0 <= count, count <= 1, Or(repeat, count == 0)],
      And(count <= count + If(insert, 1, 0), count + If(insert, 1, 0) <= 1,
          Or(Not(repeat), count + If(insert, 1, 0) == count)))

# Menu fallback when the browser does not implement focusgroup. All actions
# start on an enabled menu item. Moving down and up must be mutual inverses.
down, up = (i+1) % n, (i-1+n) % n
prove('menu keyboard wrap', [n > 0, i >= 0, i < n],
      And(0 <= down, down < n, 0 <= up, up < n, (down-1+n) % n == i, (up+1) % n == i))

# Expanding a single marker inserts k nodes after the parent at p. Rebase by
# actual length; reported lengths in imported comments need not be accurate.
p, k = Ints('p k')
rebased = If(p < i, i+k, i)
prove('expanded branch index', [0 <= p, p < n, 0 <= i, i < n, k > 0],
      And(0 <= rebased, rebased < n+k, Or(rebased <= p, rebased > p+k),
          If(rebased > p, rebased-k, rebased) == i))


# Owners on the target rank are counted once per distinct forward parent.
# Prefer sibling groups over isolated incoming links. Return edges contribute
# to neither count. 0 means absent, 1 means unique and 2 means ambiguous.
families, singletons = Ints('families singletons')
forward, sibling = Bools('forward sibling')


def owner_state(groups, singles):
    return If(groups > 0, cap(groups), cap(singles))


new_groups = families + If(And(forward, sibling), 1, 0)
new_singles = singletons + If(And(forward, Not(sibling)), 1, 0)
old_owner = owner_state(families, singletons)
new_owner = owner_state(new_groups, new_singles)
prove('unique sibling owner', [families >= 0, singletons >= 0], And(
    (old_owner == 1) == Or(families == 1, And(families == 0, singletons == 1)),
    Or(forward, new_owner == old_owner),
    Or(families != 1, And(forward, sibling), new_owner == 1),
    Or(families == 0, Not(And(forward, sibling)), new_owner == 2)))

# linkStyle numbers count the flattened edge sequence, starting at zero.
# A Tab at slot k shifts exactly the old suffix, leaving a hole for its new
# edge. Deleting it is the inverse. The same argument holds for a parallel
# occurrence numbered among edges with the same ordered pair of endpoints.
def add_slot(x):
    return If(x < k, x, x+1)


def drop_slot(x):
    return If(x < k, x, x-1)


prove('linkStyle insertion and deletion', [0 <= k, k <= n, 0 <= i, i < j, j < n], And(
    0 <= add_slot(i), add_slot(i) < add_slot(j), add_slot(j) <= n,
    add_slot(i) != k, add_slot(j) != k, drop_slot(add_slot(i)) == i,
    drop_slot(add_slot(j)) == j))
prove('surviving parallel occurrence', [0 <= k, k < n, 0 <= i, i < n, i != k], And(
    0 <= drop_slot(i), drop_slot(i) < n-1, add_slot(drop_slot(i)) == i))

# Manual sorting moves a single statement before a target statement. Its
# edge has a single source and target. Every other edge keeps relative order.
destination = If(a < b, b-1, b)


def move_slot(x):
    compact = If(x < a, x, x-1)
    return If(x == a, destination, If(compact < destination, compact, compact+1))


prove('linkStyle reorder permutation', [0 <= a, a < n, 0 <= b, b < n, a != b,
      0 <= i, i < j, j < n], And(move_slot(a)+1 == move_slot(b),
      0 <= move_slot(i), move_slot(i) < n, 0 <= move_slot(j), move_slot(j) < n,
      move_slot(i) != move_slot(j), Or(i == a, j == a, move_slot(i) < move_slot(j))))

# Each Mermaid update invalidates the copier. A read either uses the only
# valid snapshot or initializes a new one. This models generation freshness,
# not the equivalence of the copy operation, which is tested on the real API.
rev, cached = Ints('rev cached')
update, read = Bools('update read')
next_rev = If(update, rev+1, rev)
invalidated = If(update, -1, cached)
next_copy = If(And(read, invalidated == -1), next_rev, invalidated)
prove('configuration generation', [rev >= 0, Or(cached == -1, cached == rev)],
      And(Or(next_copy == -1, next_copy == next_rev), Or(Not(read), next_copy == next_rev)))

# close events are dispatched asynchronously by the browser. Once reopened,
# a stale close event must leave both the payload and its revision untouched.
opened, payload, late_close = Bools('opened payload late_close')
release = And(late_close, Not(opened))
remaining_payload = And(payload, Not(release))
new_rev = If(release, rev+1, rev)
prove('dialog reopen preserves payload', [late_close, rev >= 0], And(
      If(opened, remaining_payload == payload, Not(remaining_payload)),
      If(opened, new_rev == rev, new_rev > rev)))

# previewNavigation.insertionOffset: among offsets that fit in the spare
# margin, the chosen translation minimizes the absolute anchor displacement.
delta, available, size, alternative = Reals('delta available size alternative')
limit = If(available > size, (available-size)/2, 0)
offset = If(delta < -limit, -limit, If(delta > limit, limit, delta))
def distance(value):
    return If(value < 0, -value, value)
prove('insertion stays in viewport', [], And(-limit <= offset, offset <= limit))
prove('insertion minimizes displacement', [-limit <= alternative, alternative <= limit],
      distance(delta-offset) <= distance(delta-alternative))
prove('insertion preserves reachable anchor', [-limit <= delta, delta <= limit], offset == delta)

# documentLock.ts: serialized readwrite transactions, both tabs start on
# the same generation. Only a changed snapshot increments the generation.
seen, current = Ints('seen current')
changed, second_changed = Bools('changed second_changed')
first_publish = And(seen == current, changed)
following = If(first_publish, current + 1, current)
second_publish = And(seen == following, second_changed)
prove('one publisher per shared generation', [seen >= 0, current >= 0],
      Not(And(first_publish, second_publish)))
prove('unchanged snapshot keeps next writer eligible', [seen == current, Not(changed), second_changed],
      second_publish)

# davSyncState.syncPlan and useWorkDocuments.applySync, excluding explicit
# conflict choices. Revisions stand for equality of canonical documents, not
# device timestamps. A read-only check cannot issue a PUT.
base, here, there, edited = Ints("dav_base dav_local dav_remote dav_current")
allow_upload, same_target = Bools("dav_upload dav_same_target")
equal, pull, conflict, push, pending = range(5)
plan = If(here == there, equal, If(base == here, pull, If(base != there, conflict,
          If(allow_upload, push, pending))))
prove("dav divergent edits require review",
      [here != there, here != base, there != base], plan == conflict)
prove("dav upload protects remote edits", [plan == push],
      And(allow_upload, there == base, here != base))
after_pull = If(And(plan == pull, same_target, edited == here), there, edited)
prove("dav late pull preserves local edits", [Or(edited != base, Not(same_target))],
      after_pull == edited)

# Two different clients send If-Match for a common strong ETag. Assumes the
# server atomically checks it and assigns a different ETag on a content change.
tag, new_tag, server = Ints("dav_etag dav_new_etag dav_server")
won_first = tag == server
won_second = tag == If(won_first, new_tag, server)
prove("dav at most one conditional writer", [tag != new_tag],
      Not(And(won_first, won_second)))
