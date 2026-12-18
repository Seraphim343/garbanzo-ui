"use strict";
// Small offline highlighter for the knowledge base. Input is raw text, output is safe HTML.
//
// createHighlighter({ address, name }) where
//   address(value, deep) -> link target for a function or global at that address, else null
//   name(word)           -> { href, cls } for a known function, structure or enum, else null
window.createHighlighter = function (resolve) {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const tok = (cls, text, href) =>
    href ? "<a class='" + cls + "' href='#" + esc(href) + "'>" + esc(text) + "</a>"
      : cls ? "<span class='" + cls + "'>" + esc(text) + "</span>" : esc(text);
  const words = (s) => new Set(s.split(" "));

  const CPP_KEYWORDS = words("alignas alignof asm auto break case catch class const consteval " +
    "constexpr const_cast continue decltype default delete do dynamic_cast else enum explicit " +
    "extern false final for friend goto if import inline mutable namespace new noexcept nullptr " +
    "NULL operator override private protected public register reinterpret_cast requires return " +
    "sizeof static static_assert static_cast struct switch template this thread_local throw true " +
    "try typedef typeid typename union using virtual volatile while concept __asm __cdecl " +
    "__fastcall __thiscall __stdcall __forceinline __declspec __spoils __noreturn " +
    "abstract extends implements instanceof package synchronized throws");
  const CPP_TYPES = words("void bool char short int long float double signed unsigned wchar_t " +
    "size_t ptrdiff_t uint ushort uchar ulong byte word dword qword code float10 BOOL BOOL1 " +
    "_BOOL1 _BYTE _WORD _DWORD _QWORD __int8 __int16 __int32 __int64 String boolean Vec std");
  const TYPE_LIKE = /^(u?int(8|16|32|64)?(_t)?|undefined\d?|\w+_[st]|u?intptr_t)$/;
  const PY_KEYWORDS = words("False None True and as assert async await break class continue def " +
    "del elif else except finally for from global if import in is lambda nonlocal not or pass " +
    "raise return try while with yield self");

  // Names the decompilers invent from an address.
  const AUTO = /^_?(?:FUN|LAB|DAT|PTR|UNK|sub|loc|dword|byte|word|flt|dbl|unk|off|stru|asc|switchD|caseD)_(?:\w*?_)?([0-9A-Fa-f]{8})$/;

  // A number: coloured as an address when it names something or is written like one.
  function number(text, deep) {
    const m = text.match(/^0[xX]([0-9A-Fa-f]+)/);
    if (m) {
      const v = parseInt(m[1], 16);
      if (v >= 0x400000) {
        const href = resolve.address(v, deep);
        const written = m[1].length === 8 &&
          ((v < 0x800000) || (v >= 0x82000000 && v < 0x87000000));
        if (href || written) return tok("tk-a", text, href);
      }
    }
    return tok("tk-n", text);
  }

  function identifier(text, before, after, deep) {
    if (CPP_KEYWORDS.has(text)) return tok("tk-k", text);
    if (CPP_TYPES.has(text)) return tok("tk-t", text);
    const auto = text.match(AUTO);
    if (auto) return tok("tk-a", text, resolve.address(parseInt(auto[1], 16), deep));
    const member = /(\.|->)$/.test(before);
    const call = after.startsWith("(");  // "name (" is how prose reads, not a call
    if (!member && text.length > 3) {
      // Hex-Rays writes C++ names as _Name__mangled
      const known = resolve.name(text) || resolve.name(text.replace(/^_(.*?)__.*$/, "$1"));
      if (known) return tok(known.cls, text, known.href);
    }
    if (TYPE_LIKE.test(text)) return tok("tk-t", text);
    return tok(call ? "tk-f" : "", text);
  }

  // Runs a tokenising expression over the text; render() gets each match.
  function scan(text, re, render) {
    let out = "", at = 0, m;
    re.lastIndex = 0;
    while ((m = re.exec(text))) {
      out += esc(text.slice(at, m.index)) + render(m);
      at = re.lastIndex;
    }
    return out + esc(text.slice(at));
  }

  function cpp(text, deep) {
    const re = /(\/\/.*|\/\*[\s\S]*?(?:\*\/|$))|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')|(^[ \t]*#[ \t]*[a-z]+)|((?<![\w$])(?:0[xX][0-9A-Fa-f]+|\d+(?:\.\d*)?(?:[eE][+-]?\d+)?)(?:i64|[uUlLfF])*)|([A-Za-z_$][\w$]*)/gm;
    return scan(text, re, (m) => {
      if (m[1]) return "<span class='tk-c'>" + addresses(m[1], deep) + "</span>";
      if (m[2]) return tok("tk-s", m[2]);
      if (m[3]) return tok("tk-p", m[3]);
      if (m[4]) return number(m[4], deep);
      return identifier(m[5], text.slice(Math.max(0, m.index - 2), m.index),
        text.slice(m.index + m[5].length, m.index + m[5].length + 3), deep);
    });
  }

  function python(text) {
    const re = /(#.*)|([rbf]{0,2}(?:"""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'))|((?<![\w])(?:0[xX][0-9A-Fa-f]+|\d+(?:\.\d+)?)\b)|([A-Za-z_]\w*)/g;
    return scan(text, re, (m) => {
      if (m[1]) return "<span class='tk-c'>" + addresses(m[1], true) + "</span>";
      if (m[2]) return tok("tk-s", m[2]);
      if (m[3]) return number(m[3], true);
      if (PY_KEYWORDS.has(m[4])) return tok("tk-k", m[4]);
      return tok(/^\s*\(/.test(text.slice(m.index + m[4].length, m.index + m[4].length + 3))
        ? "tk-f" : "", m[4]);
    });
  }

  // Disassembly lines: "004c6e50  MOV EAX,dword ptr [0x...] ; symbol"
  function asm(text) {
    const operand = /\b(E?[ABCD]X|[ABCD][HL]|E?[SD]I|E?[BS]P|ST\d|XMM\d|[CDEFGS]S)\b|\b(byte|word|dword|qword|float|double|ptr)\b|(-?\b0x[0-9a-fA-F]+\b|\b\d+\b)|([A-Za-z_]\w*)/g;
    return text.split("\n").map((line) => {
      const m = line.match(/^([0-9a-f]{8})(\s+)(\S+)(.*?)(\s;.*)?$/);
      if (!m) return esc(line);
      const [, at, gap, mnemonic, rest, note] = m;
      return tok("tk-a tk-dim", at) + gap + tok("tk-k", mnemonic) +
        scan(rest, operand, (o) => o[1] ? tok("tk-r", o[1]) : o[2] ? tok("tk-t", o[2])
          : o[3] ? number(o[3], true) : esc(o[4])) +
        (note ? "<span class='tk-c'>" + scan(note, /[A-Za-z_]\w+/g,
          (w) => identifier(w[0], "", "", true)) + "</span>" : "");
    }).join("\n");
  }

  // Ordinary text: only addresses are marked.
  function addresses(text, deep) {
    return scan(text, /(?<![\w#\/])0x[0-9A-Fa-f]{6,8}\b/g, (m) => number(m[0], deep));
  }

  return {
    code(text, lang, deep) {
      if (lang === "asm") return asm(text);
      if (lang === "py") return python(text);
      // a bare file name such as iw3mp-17.exe is not code
      if (lang === "plain" || /^[\w\-.\/\\]+\.(exe|dll|hpp|cpp|py|java|md|gsc|json|tsv|i64)$/i.test(text))
        return addresses(text, true);
      return cpp(text, !!deep);
    },
    addresses: (text) => addresses(text, true),
  };
};
