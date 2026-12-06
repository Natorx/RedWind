/**
 * 验证 drives.rs 中 mapped_remotes() 的解析逻辑。
 *
 * 直接跑 `net use` 并用与 Rust 相同的算法解析，
 * 确认 14 个映射盘能被正确提取出「盘符 + UNC + 状态」。
 */
import { execFileSync } from 'node:child_process';

const results = [];
const check = (label, cond, extra = '') => {
  results.push({ label, ok: !!cond });
  console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${label}${cond ? '' : '  → ' + extra}`);
};

/** 复刻 Rust 的 mapped_remotes() */
function mappedRemotes() {
  const text = execFileSync('net', ['use'], { encoding: 'utf8' });
  const list = [];
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim();
    if (!t.includes('\\\\') || !t.includes(':')) continue;
    const cols = t.split(/\s+/);
    if (cols.length < 3) continue;

    let letter = '';
    let unc = '';
    for (const c of cols) {
      if (
        !letter &&
        c.length === 2 &&
        c.endsWith(':') &&
        /[A-Za-z]/.test(c[0])
      ) {
        letter = c;
      } else if (!unc && c.startsWith('\\\\')) {
        unc = c;
      }
    }
    if (!letter || !unc) continue;
    list.push({ letter, unc, status: cols[0] });
  }
  return list;
}

/** 复刻 Rust 的 split_unc() */
function splitUnc(unc) {
  const body = unc.replace(/^\\+/, '');
  const parts = body.split('\\');
  const host = parts[0] ?? '';
  const share = (parts[1] ?? '').split('\\')[0];
  return { host, share };
}

console.log('\n=== net use 解析验证 ===\n');

const remotes = mappedRemotes();
console.log(`  解析出 ${remotes.length} 个映射盘\n`);

check('能解析出映射盘', remotes.length > 0, `得到 ${remotes.length} 个`);

// 逐条显示
console.log('  盘符  状态            UNC                              主机            共享');
for (const r of remotes) {
  const { host, share } = splitUnc(r.unc);
  console.log(
    `  ${r.letter.padEnd(5)} ${r.status.padEnd(15)} ${r.unc.padEnd(33)} ${host.padEnd(15)} ${share}`,
  );
}
console.log();

// 断言：全部指向 192.168.101.6
const hosts = [...new Set(remotes.map((r) => splitUnc(r.unc).host))];
check(
  '全部指向同一主机 192.168.101.6',
  hosts.length === 1 && hosts[0] === '192.168.101.6',
  JSON.stringify(hosts),
);

// 断言：盘符不重复
const letters = remotes.map((r) => r.letter);
check('盘符无重复', new Set(letters).size === letters.length);

// 断言：共享名都能正确拆出
const badShare = remotes.filter((r) => !splitUnc(r.unc).share);
check('共享名全部可解析', badShare.length === 0, JSON.stringify(badShare));

// 断言：状态都是 OK
const nonOk = remotes.filter((r) => !r.status.toUpperCase().includes('OK'));
check('全部状态为 OK', nonOk.length === 0, JSON.stringify(nonOk.map((r) => `${r.letter}=${r.status}`)));

const failed = results.filter((r) => !r.ok).length;
console.log(`\n=== 结果：${results.length - failed} 通过 / ${failed} 失败 ===\n`);
process.exit(failed === 0 ? 0 : 1);
