<?php
/**
 * lib/repo.php —— 数据访问层（唯一的 SQL 出口）
 *
 * 后台和前台都只通过这里的函数取/存数据；将来换 MySQL 也只需要动这个文件和 db.php。
 */
declare(strict_types=1);

/** 各表允许写入的字段（白名单，防止表单伪造字段） */
function table_columns(): array
{
    return [
        'friends' => ['name', 'desc', 'href', 'logo', 'sort', 'visible'],
        'friend_applies' => ['name', 'desc', 'href', 'logo', 'contact', 'status', 'friend_id', 'ip', 'created_at', 'reviewed_at'],
        'works' => ['title', 'year', 'icon', 'desc', 'tags', 'href', 'detail', 'sort', 'visible'],
        'posts' => ['date', 'title', 'excerpt', 'content', 'href', 'sort', 'cat_id', 'visible'],
        'categories' => ['name', 'desc', 'sort', 'visible'],
        'photos' => ['src', 'caption', 'sort', 'visible'],
        'contacts' => ['grp', 'icon', 'color', 'img', 'title', 'href', 'sort', 'visible'],
        'comments' => ['post_id', 'parent_id', 'name', 'email', 'content', 'status', 'ip', 'ua', 'created_at'],
    ];
}

/* ---------------- 设置（键值表） ---------------- */
function settings_all(): array
{
    static $cache = null;
    if ($cache !== null) return $cache;
    $cache = [];
    foreach (db()->query('SELECT name, value FROM settings') as $r) {
        $cache[$r['name']] = $r['value'];
    }
    return $cache;
}

function setting_get(string $name, string $default = ''): string
{
    $all = settings_all();
    return array_key_exists($name, $all) ? (string)$all[$name] : $default;
}

function setting_set(string $name, string $value): void
{
    db()->prepare('INSERT INTO settings(name, value) VALUES(?, ?)
                   ON CONFLICT(name) DO UPDATE SET value = excluded.value')
        ->execute([$name, $value]);
}

function setting_set_many(array $values): void
{
    tx(function () use ($values) {
        foreach ($values as $k => $v) setting_set((string)$k, (string)$v);
    });
}

/* ---------------- 通用表操作 ---------------- */
/** 列表；$onlyVisible = true 时只取前台可见项 */
function rows(string $table, bool $onlyVisible = false): array
{
    $sql = 'SELECT * FROM ' . $table;
    if ($onlyVisible) $sql .= ' WHERE visible = 1';
    $sql .= ' ORDER BY sort ASC, id ASC';
    return db()->query($sql)->fetchAll();
}

function row_one(string $table, int $id): ?array
{
    $st = db()->prepare('SELECT * FROM ' . $table . ' WHERE id = ?');
    $st->execute([$id]);
    $r = $st->fetch();
    return $r ?: null;
}

/** 插入或更新，返回 id；$data 里的字段会按白名单过滤 */
function row_save(string $table, array $data, ?int $id = null): int
{
    $cols = table_columns()[$table] ?? [];
    $data = array_intersect_key($data, array_flip($cols));
    if (!$data) return 0;

    if ($id) {
        $set = implode(', ', array_map(fn($c) => $c . ' = ?', array_keys($data)));
        $params = array_values($data);
        $params[] = $id;
        db()->prepare('UPDATE ' . $table . ' SET ' . $set . ' WHERE id = ?')->execute($params);
        return $id;
    }

    $names = array_keys($data);
    $sql = 'INSERT INTO ' . $table . '(' . implode(',', $names) . ') VALUES('
         . implode(',', array_fill(0, count($names), '?')) . ')';
    db()->prepare($sql)->execute(array_values($data));
    return (int)db()->lastInsertId();
}

function row_delete(string $table, int $id): void
{
    db()->prepare('DELETE FROM ' . $table . ' WHERE id = ?')->execute([$id]);
}

/** 切换显示/隐藏 */
function row_toggle(string $table, int $id): void
{
    db()->prepare('UPDATE ' . $table . ' SET visible = 1 - visible WHERE id = ?')->execute([$id]);
}

/** 上移/下移：与相邻项交换 sort */
function row_move(string $table, int $id, string $dir): void
{
    $cur = row_one($table, $id);
    if (!$cur) return;
    $op = $dir === 'up' ? '<' : '>';
    $order = $dir === 'up' ? 'DESC' : 'ASC';
    $st = db()->prepare('SELECT * FROM ' . $table . ' WHERE sort ' . $op . ' ? OR (sort = ? AND id ' . $op . ' ?)
                         ORDER BY sort ' . $order . ', id ' . $order . ' LIMIT 1');
    $st->execute([$cur['sort'], $cur['sort'], $id]);
    $other = $st->fetch();
    if (!$other) return;

    tx(function () use ($table, $cur, $other) {
        $a = (int)$cur['sort'];
        $b = (int)$other['sort'];
        if ($a === $b) {
            // 同序号时用 id 兜底，避免交换后顺序没变化
            $b = $a + ($a <= $b ? 1 : -1);
        }
        db()->prepare('UPDATE ' . $table . ' SET sort = ? WHERE id = ?')->execute([$b, (int)$cur['id']]);
        db()->prepare('UPDATE ' . $table . ' SET sort = ? WHERE id = ?')->execute([$a, (int)$other['id']]);
    });
}

/** 新增时自动接在最后 */
function next_sort(string $table): int
{
    return (int)db()->query('SELECT COALESCE(MAX(sort), 0) + 1 FROM ' . $table)->fetchColumn();
}

/* ---------------- 文本/结构化字段互转 ---------------- */
/** "CSS|#f70808" 每行一条 → [['label'=>'CSS','color'=>'#f70808'], ...] */
function parse_pairs(string $text): array
{
    $out = [];
    foreach (preg_split('/\R/u', $text) as $line) {
        $line = trim($line);
        if ($line === '') continue;
        $parts = array_map('trim', explode('|', $line));
        $out[] = $parts;
    }
    return $out;
}

/* ---------------- 前台数据（api.php 用） ---------------- */
/* ---------------- 博客：搜索 / 分页 / 单篇 ---------------- */

/** LIKE 里的 % _ \ 要转义，否则用户搜 "100%" 会变成通配 */
function like_escape(string $s): string
{
    return str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], $s);
}

/* ---------------- 博客：分类 ---------------- */
/** id => 分类行（一次查询，后面按 id 取名字用） */
function categories_map(): array
{
    static $map = null;
    if ($map !== null) return $map;
    $map = [];
    foreach (db()->query('SELECT * FROM categories ORDER BY sort ASC, id ASC') as $c) {
        $map[(int)$c['id']] = $c;
    }
    return $map;
}

/** 前台可用的分类（含各分类下的文章数）；$onlyVisible = false 时后台也能用 */
function categories_list(bool $onlyVisible = true): array
{
    $counts = [];
    foreach (db()->query('SELECT cat_id, COUNT(*) AS n FROM posts WHERE visible = 1 GROUP BY cat_id') as $r) {
        $counts[(int)$r['cat_id']] = (int)$r['n'];
    }
    $out = [];
    foreach (categories_map() as $id => $c) {
        if ($onlyVisible && (int)$c['visible'] !== 1) continue;
        $out[] = [
            'id'      => $id,
            'name'    => (string)$c['name'],
            'desc'    => (string)$c['desc'],
            'count'   => $counts[$id] ?? 0,
            'visible' => (int)$c['visible'],
            'sort'    => (int)$c['sort'],
        ];
    }
    return $out;
}

/** 把正文压成一行纯文本，用作没填摘要时的兜底 */
function post_plain(string $text, int $limit = 120): string
{
    $text = trim((string)preg_replace('/\s+/u', ' ', strip_tags($text)));
    $len = function_exists('mb_strlen') ? mb_strlen($text) : strlen($text);
    if ($len <= $limit) return $text;
    return (function_exists('mb_substr') ? mb_substr($text, 0, $limit) : substr($text, 0, $limit)) . '…';
}

/** 取正文第一张图当列表封面：Markdown 图片语法和 HTML <img> 都认 */
function post_cover(string $content): ?string
{
    if (preg_match('/!\[[^\]]*\]\(\s*<?([^\s)>]+)>?[^)]*\)/u', $content, $m)) return $m[1];
    if (preg_match('/<img[^>]+src\s*=\s*["\']([^"\']+)["\']/i', $content, $m)) return $m[1];
    return null;
}

/** 清掉摘要里的 Markdown 残留：图片语法整段去掉，链接语法只留文字 */
function excerpt_clean(string $s): string
{
    $s = (string)preg_replace('/!\[[^\]]*\]\([^)]*\)/u', '', $s);
    $s = (string)preg_replace('/\[([^\]]*)\]\([^)]*\)/u', '$1', $s);
    $s = (string)preg_replace('/<img[^>]*>/i', '', $s);
    return trim((string)preg_replace('/\s+/u', ' ', strip_tags($s)));
}

function post_payload(array $row, bool $withContent = false): array
{
    $excerpt = excerpt_clean(trim((string)$row['excerpt']));
    if ($excerpt === '') $excerpt = post_plain(excerpt_clean((string)$row['content']), 100);

    $cat = null;
    $cid = (int)($row['cat_id'] ?? 0);
    if ($cid > 0) {
        $c = categories_map()[$cid] ?? null;
        if ($c !== null && (int)$c['visible'] === 1) {
            $cat = ['id' => $cid, 'name' => (string)$c['name']];
        }
    }

    $out = [
        'id'      => (int)$row['id'],
        'date'    => (string)$row['date'],
        'title'   => (string)$row['title'],
        'excerpt' => $excerpt,
        'cover'   => post_cover((string)$row['content']),
        'href'    => $row['href'] !== '' ? (string)$row['href'] : null,
        'cat'     => $cat,
    ];
    if ($withContent) $out['content'] = (string)$row['content'];
    return $out;
}

/**
 * 文章列表：关键词搜索 + 分页（只出可见文章）
 * 排序和前台一致：日期倒序，同日期按 sort、再按 id
 */
function posts_page(string $q = '', int $page = 1, int $per = 8, int $catId = 0): array
{
    $per = max(1, min($per, 30));
    $page = max(1, $page);
    $q = trim($q);
    $catId = max(0, $catId);

    $where = 'WHERE visible = 1';
    $params = [];
    if ($q !== '') {
        $where .= " AND (title LIKE ? ESCAPE '\\' OR excerpt LIKE ? ESCAPE '\\' OR content LIKE ? ESCAPE '\\')";
        $like = '%' . like_escape($q) . '%';
        $params = [$like, $like, $like];
    }
    if ($catId > 0) {
        $where .= ' AND cat_id = ?';
        $params[] = $catId;
    }

    $st = db()->prepare('SELECT COUNT(*) FROM posts ' . $where);
    $st->execute($params);
    $total = (int)$st->fetchColumn();

    $pages = max(1, (int)ceil($total / $per));
    $page = min($page, $pages);
    $offset = ($page - 1) * $per;

    $st = db()->prepare(
        'SELECT * FROM posts ' . $where
        . ' ORDER BY date DESC, sort ASC, id DESC LIMIT ' . $per . ' OFFSET ' . $offset
    );
    $st->execute($params);

    $items = [];
    foreach ($st->fetchAll() as $row) $items[] = post_payload($row);

    return ['total' => $total, 'page' => $page, 'per' => $per, 'pages' => $pages, 'q' => $q, 'cat' => $catId,
            'categories' => categories_list(),
            'totalAll' => (int)db()->query('SELECT COUNT(*) FROM posts WHERE visible = 1')->fetchColumn(),
            'items' => $items];
}

function post_by_id(int $id): ?array
{
    $st = db()->prepare('SELECT * FROM posts WHERE id = ? AND visible = 1');
    $st->execute([$id]);
    $row = $st->fetch();
    return $row ? post_payload($row, true) : null;
}

/** 上一篇 / 下一篇：按列表顺序，prev 是更新的一篇，next 是更早的一篇 */
function post_neighbors(int $id): array
{
    $rows = db()->query('SELECT id, title FROM posts WHERE visible = 1 ORDER BY date DESC, sort ASC, id DESC')->fetchAll();
    foreach ($rows as $i => $r) {
        if ((int)$r['id'] === $id) {
            return [
                'prev' => isset($rows[$i - 1]) ? ['id' => (int)$rows[$i - 1]['id'], 'title' => (string)$rows[$i - 1]['title']] : null,
                'next' => isset($rows[$i + 1]) ? ['id' => (int)$rows[$i + 1]['id'], 'title' => (string)$rows[$i + 1]['title']] : null,
            ];
        }
    }
    return ['prev' => null, 'next' => null];
}

/* ---------------- 友链申请 ----------------
   前台只写 friend_applies；后台点「通过」时才写 friends，
   所以审核前不会有任何申请出现在前台。 */

/** 各状态数量：pending / approved / rejected / all */
function friend_apply_counts(): array
{
    $out = ['pending' => 0, 'approved' => 0, 'rejected' => 0, 'all' => 0];
    foreach (db()->query('SELECT status, COUNT(*) AS c FROM friend_applies GROUP BY status') as $r) {
        $s = (string)$r['status'];
        if (isset($out[$s])) $out[$s] = (int)$r['c'];
    }
    $out['all'] = $out['pending'] + $out['approved'] + $out['rejected'];
    return $out;
}

function friend_apply_pending_count(): int
{
    return (int)db()->query("SELECT COUNT(*) FROM friend_applies WHERE status = 'pending'")->fetchColumn();
}

/** $status: pending / approved / rejected / all */
function friend_applies_list(string $status = 'pending'): array
{
    if ($status === '' || $status === 'all') {
        return db()->query("SELECT * FROM friend_applies
            ORDER BY CASE status WHEN 'pending' THEN 0 WHEN 'rejected' THEN 1 ELSE 2 END, id DESC")->fetchAll();
    }
    $st = db()->prepare('SELECT * FROM friend_applies WHERE status = ? ORDER BY id DESC');
    $st->execute([$status]);
    return $st->fetchAll();
}

/** 某个 IP 在最近 $seconds 秒里提交了几条（防刷用） */
function friend_apply_recent_count(string $ip, int $seconds): int
{
    $st = db()->prepare('SELECT COUNT(*) FROM friend_applies WHERE ip = ? AND created_at >= ?');
    $st->execute([$ip, date('Y-m-d H:i:s', time() - $seconds)]);
    return (int)$st->fetchColumn();
}

function friend_apply_create(array $data): int
{
    return row_save('friend_applies', [
        'name' => (string)($data['name'] ?? ''),
        'desc' => (string)($data['desc'] ?? ''),
        'href' => (string)($data['href'] ?? ''),
        'logo' => (string)($data['logo'] ?? ''),
        'contact' => (string)($data['contact'] ?? ''),
        'status' => 'pending',
        'ip' => (string)($data['ip'] ?? ''),
        'created_at' => date('Y-m-d H:i:s'),
    ]);
}

/**
 * 通过申请：写进 friends 并标记 approved。
 * 返回 ok（新加）/ duplicate（友链里已有同链接，只标记）/ missing（没这条）/ handled（已处理过）。
 */
function friend_apply_approve(int $id): string
{
    return tx(function () use ($id): string {
        $app = row_one('friend_applies', $id);
        if (!$app) return 'missing';
        if ((string)$app['status'] !== 'pending') return 'handled';

        $href = (string)$app['href'];
        $logo = (string)($app['logo'] ?? '');
        $st = db()->prepare('SELECT id FROM friends WHERE href = ? LIMIT 1');
        $st->execute([$href]);
        $existing = $st->fetchColumn();
        $duplicate = $existing !== false && $existing !== null;

        if ($duplicate) {
            $friendId = (int)$existing;
            // 老友链没有 Logo、而这次申请带了，就顺手补上，不用手动再传一遍
            if ($logo !== '') {
                db()->prepare("UPDATE friends SET logo = ? WHERE id = ? AND (logo IS NULL OR logo = '')")
                    ->execute([$logo, $friendId]);
            }
        } else {
            $friendId = row_save('friends', [
                'name' => (string)$app['name'],
                'desc' => (string)$app['desc'],
                'href' => $href,
                'logo' => $logo,
                'sort' => next_sort('friends'),
                'visible' => 1,
            ]);
        }

        db()->prepare("UPDATE friend_applies SET status = 'approved', friend_id = ?, reviewed_at = ? WHERE id = ?")
            ->execute([$friendId, date('Y-m-d H:i:s'), $id]);

        return $duplicate ? 'duplicate' : 'ok';
    });
}

/** 拒绝 / 重新放回待审核；只允许 pending → rejected、rejected → pending */
function friend_apply_set_status(int $id, string $status): bool
{
    if (!in_array($status, ['pending', 'rejected'], true)) return false;
    $from = $status === 'pending' ? 'rejected' : 'pending';
    $st = db()->prepare('UPDATE friend_applies SET status = ?, reviewed_at = ? WHERE id = ? AND status = ?');
    $st->execute([$status, date('Y-m-d H:i:s'), $id, $from]);
    return $st->rowCount() > 0;
}

function site_payload(): array
{
    $skills = [];
    foreach (parse_pairs(setting_get('skills')) as $p) {
        if (($p[0] ?? '') === '') continue;
        $skills[] = ['label' => $p[0], 'icon' => 'fa-circle-check', 'color' => $p[1] ?? '#63e6be'];
    }

    $aboutLines = [];
    foreach (parse_pairs(setting_get('about_lines')) as $p) {
        if (count($p) < 3) continue;
        $aboutLines[] = ['icon' => $p[0], 'color' => $p[1], 'text' => $p[2]];
    }

    $sites = [];
    foreach (preg_split('/\R/u', setting_get('sites')) as $line) {
        $line = trim($line);
        if ($line !== '') $sites[] = $line;
    }

    $pay = [];
    if (($w = setting_get('pay_wechat')) !== '') $pay[] = ['label' => '微信赞赏', 'icon' => 'fa-brands fa-weixin', 'src' => $w];
    if (($a = setting_get('pay_alipay')) !== '') $pay[] = ['label' => '支付宝', 'icon' => 'fa-brands fa-alipay', 'src' => $a];

    $contacts = [];
    $quick = [];
    foreach (rows('contacts', true) as $c) {
        if ($c['grp'] === 'quick') {
            $quick[] = ['img' => $c['img'], 'title' => $c['title'], 'href' => $c['href'] !== '' ? $c['href'] : null];
        } else {
            $contacts[] = [
                'icon' => $c['icon'],
                // img 是历史字段：社交图标一直靠 FontAwesome 类名渲染，图片不起作用。
                // 这里仍然带出来，是为了让后台「社交图标」页能判断这行用了图片、给出对不上的提示。
                'img' => $c['img'],
                'color' => $c['color'] !== '' ? $c['color'] : '#141414',
                'title' => $c['title'],
                'href' => $c['href'] !== '' ? $c['href'] : null,
            ];
        }
    }

    $works = [];
    foreach (rows('works', true) as $w) {
        $tags = array_values(array_filter(array_map('trim', preg_split('/[,，、]/u', (string)$w['tags']))));
        $works[] = [
            'title' => $w['title'],
            'year' => $w['year'],
            'icon' => $w['icon'] !== '' ? $w['icon'] : 'fa-solid fa-code',
            'desc' => $w['desc'],
            'tags' => $tags,
            'href' => $w['href'] !== '' ? $w['href'] : null,
            'detail' => $w['detail'],
        ];
    }

    // 首页只带最新 3 篇：文章再多，首页的高度和数据量都不跟着涨。
    // 完整列表和搜索走 api.php?posts=1，正文走 api.php?post=ID。
    $allPosts = db()->query('SELECT * FROM posts WHERE visible = 1 ORDER BY date DESC, sort ASC, id DESC')->fetchAll();
    $posts = [];
    foreach (array_slice($allPosts, 0, 3) as $p) $posts[] = post_payload($p);
    $postsTotal = count($allPosts);

    $photos = [];
    foreach (rows('photos', true) as $p) {
        $photos[] = ['src' => $p['src'] !== '' ? $p['src'] : null, 'caption' => $p['caption']];
    }

    $friends = [];
    foreach (rows('friends', true) as $f) {
        $friends[] = [
            'name' => $f['name'],
            'desc' => $f['desc'],
            'href' => $f['href'] !== '' ? $f['href'] : null,
            'logo' => trim((string)($f['logo'] ?? '')) !== '' ? (string)$f['logo'] : null,
        ];
    }

    return [
        'name' => setting_get('name', '小悟大人'),
        'sign' => setting_get('sign'),
        'status' => setting_get('status'),
        'avatar' => setting_get('avatar', 'img/avatar.svg'),
        'avatarText' => setting_get('avatar_text', '悟'),
        'favicon' => setting_get('favicon', DEFAULT_FAVICON) ?: DEFAULT_FAVICON,
        'music' => [
            'src' => setting_get('music_src', DEFAULT_MUSIC_SRC),
            'title' => setting_get('music_title', DEFAULT_MUSIC_TITLE),
            'cover' => setting_get('music_cover', DEFAULT_MUSIC_COVER),
        ],
        'skills' => $skills,
        'about' => ['version' => setting_get('about_version'), 'lines' => $aboutLines],
        'pay' => $pay,
        'contacts' => $contacts,
        'quick' => $quick,
        'works' => $works,
        'posts' => $posts,
        'postsTotal' => $postsTotal,
        'categories' => categories_list(),
        'photos' => $photos,
        'friends' => $friends,
        'sites' => $sites,
        'footer' => [
            'icp' => setting_get('icp_text'),
            'icpHref' => setting_get('icp_href'),
            'since' => setting_get('since'),
            'year' => setting_get('year'),
        ],
        'lockInspect' => setting_get('lock_inspect') === '1',
        'welcomeToast' => setting_get('welcome_toast') === '1',
    ];
}

/* ---------------- 游客评论 ----------------
   前台只读 approved；提交一律落 pending，后台审核通过后才有机会出现。
   email 只在后台用，comment_payload() 里根本不输出，杜绝从接口泄露。 */

/** 单条评论对外的样子（不含 email / ip / ua） */
function comment_payload(array $row, string $authorName = ''): array
{
    $name = trim((string)$row['name']);
    $isAuthor = $authorName !== '' && $name === $authorName;
    return [
        'id'       => (int)$row['id'],
        'name'     => $name,
        'initial'  => mb_substr($name, 0, 1),
        'content'  => (string)$row['content'],
        'date'     => (string)$row['created_at'],
        'author'   => $isAuthor,
    ];
}

/** 某篇文章下已通过的评论，按时间正序 */
function comments_for_post(int $postId, int $limit = 200): array
{
    $st = db()->prepare(
        "SELECT * FROM comments WHERE post_id = ? AND status = 'approved' ORDER BY id ASC LIMIT " . max(1, $limit)
    );
    $st->execute([$postId]);
    $author = setting_get('name', '小悟大人');
    $out = [];
    foreach ($st->fetchAll() as $r) $out[] = comment_payload($r, $author);
    return $out;
}

function comments_approved_count(int $postId): int
{
    $st = db()->prepare("SELECT COUNT(*) FROM comments WHERE post_id = ? AND status = 'approved'");
    $st->execute([$postId]);
    return (int)$st->fetchColumn();
}

/** 某个 IP 在最近 $seconds 秒里提交了几条（防刷用） */
function comment_recent_count(string $ip, int $seconds): int
{
    $st = db()->prepare('SELECT COUNT(*) FROM comments WHERE ip = ? AND created_at >= ?');
    $st->execute([$ip, date('Y-m-d H:i:s', time() - $seconds)]);
    return (int)$st->fetchColumn();
}

function comment_create(array $data): int
{
    return row_save('comments', [
        'post_id'    => (int)($data['post_id'] ?? 0),
        'parent_id'  => (int)($data['parent_id'] ?? 0),
        'name'       => (string)($data['name'] ?? ''),
        'email'      => (string)($data['email'] ?? ''),
        'content'    => (string)($data['content'] ?? ''),
        'status'     => 'pending',
        'ip'         => (string)($data['ip'] ?? ''),
        'ua'         => (string)($data['ua'] ?? ''),
        'created_at' => date('Y-m-d H:i:s'),
    ]);
}

/** 各状态数量：pending / approved / spam / all */
function comment_counts(): array
{
    $out = ['pending' => 0, 'approved' => 0, 'spam' => 0, 'all' => 0];
    foreach (db()->query('SELECT status, COUNT(*) AS c FROM comments GROUP BY status') as $r) {
        $s = (string)$r['status'];
        if (isset($out[$s])) $out[$s] = (int)$r['c'];
    }
    $out['all'] = $out['pending'] + $out['approved'] + $out['spam'];
    return $out;
}

function comment_pending_count(): int
{
    return (int)db()->query("SELECT COUNT(*) FROM comments WHERE status = 'pending'")->fetchColumn();
}

/** 后台列表；$status: pending / approved / spam / all，顺手带上文章标题 */
function comments_list(string $status = 'pending'): array
{
    $sql = 'SELECT c.*, p.title AS post_title FROM comments c LEFT JOIN posts p ON p.id = c.post_id';
    $params = [];
    if ($status !== '' && $status !== 'all') {
        $sql .= ' WHERE c.status = ?';
        $params[] = $status;
    }
    $sql .= " ORDER BY CASE c.status WHEN 'pending' THEN 0 WHEN 'spam' THEN 2 ELSE 1 END, c.id DESC";
    $st = db()->prepare($sql);
    $st->execute($params);
    return $st->fetchAll();
}

/** 改状态；只接受白名单里的值，返回是否真的改动了 */
function comment_set_status(int $id, string $status): bool
{
    if (!in_array($status, ['pending', 'approved', 'spam'], true)) return false;
    row_save('comments', ['status' => $status], $id);
    return true;
}
