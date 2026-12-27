"use strict";
// "Using in Overlay Projects": C++20 written only from what the knowledge base already holds.
// The rule throughout: an address, offset, type or calling convention is copied from the data or
// left out. Nothing here reads the overlay's own excerpts, which stay behind their spoiler.
//
// createOverlayGuide({ id, about }) -> { func(f, info), struct(s), global(g) }
// Each returns null (nothing to say) or { unavailable: reason } / { blocks: [...] } plus notes,
// where a block is { title, code } and a note is plain text.
window.createOverlayGuide = function (game) {
  const hex = (n, w) => "0x" + n.toString(16).toUpperCase().padStart(w || 0, "0");
  const space = "kb::" + String(game.id).replace(/\W/g, "_");
  const stamp = (String(game.about || "").match(/PE timestamp (0x[0-9A-Fa-f]+)/) || [])[1];
  const exe = (String(game.about || "").match(/^([\w.-]+\.exe)/) || [])[1] ||
    (game.id === "cod4" ? "iw3mp-17.exe" : "the game's executable");

  const IN_PROCESS = "In-process only: the address means something only inside the game's own process " +
    "(a DLL loaded into it). An external overlay, running as its own process, cannot call it.";

  // the check to make before trusting any address below
  function adapter() {
    return "#include <windows.h>\n#include <cstdint>\n\n" +
      "static_assert(sizeof(void*) == 4, \"These addresses are for a 32-bit x86 build.\");\n\n" +
      "namespace " + space + " {\n\n" +
      "// The addresses belong to " + exe + " loaded at 0x00400000.\n" +
      (stamp ? "[[nodiscard]] inline bool is_expected_build() noexcept\n{\n" +
        "    const auto* base = reinterpret_cast<const std::uint8_t*>(GetModuleHandleW(nullptr));\n" +
        "    if (reinterpret_cast<std::uintptr_t>(base) != 0x00400000) return false;\n" +
        "    const auto* dos = reinterpret_cast<const IMAGE_DOS_HEADER*>(base);\n" +
        "    const auto* nt = reinterpret_cast<const IMAGE_NT_HEADERS32*>(base + dos->e_lfanew);\n" +
        "    return nt->FileHeader.TimeDateStamp == " + stamp + ";\n}\n"
        : "// The knowledge base records no PE timestamp for this build: check the executable's\n" +
        "// name, version or hash yourself before using any of them.\n" +
        "[[nodiscard]] inline bool is_expected_base() noexcept\n{\n" +
        "    return reinterpret_cast<std::uintptr_t>(GetModuleHandleW(nullptr)) == 0x00400000;\n}\n") +
      "\n} // namespace " + space;
  }

  // ---- functions -----------------------------------------------------------------------------
  // f.x is the page's own call example: a comment, forward declarations, the type, the pointer
  function callExample(f) {
    const lines = f.x.split("\n");
    const at = lines.findIndex((l) => /^using \w+_t = .+;$/.test(l));
    if (at < 0) return null;
    const name = lines[at].match(/^using (\w+)_t/)[1];
    const address = (f.x.match(/reinterpret_cast<\w+>\((0x[0-9A-Fa-f]+)\)/) || [])[1];
    const call = lines.slice(at + 1).find((l) => l.includes(name + "("));
    if (!address || !call) return null;
    const basis = lines[0].replace(/^\/\/\s*/, "");
    const declared = lines.slice(1, at).filter((l) => l.trim());
    return {
      basis,
      declared,
      wrapper: "#include <windows.h>\n#include <cstdint>\n\n" +
        (declared.length ? declared.join("\n") + "\n\n" : "") +
        "namespace " + space + " {\n\n" +
        "// " + basis + "\n" + lines[at] + "\n\n" +
        "inline constexpr std::uintptr_t " + name + "_address = " + address + ";\n\n" +
        "[[nodiscard]] inline " + name + "_t get_" + name + "() noexcept\n{\n" +
        "    return reinterpret_cast<" + name + "_t>(" + name + "_address);\n}\n\n" +
        "} // namespace " + space,
      use: "// After the build check, and from the thread the game itself would call it on.\n" +
        "// The argument names are placeholders for values you supply.\n" +
        call.replace(new RegExp("\\b" + name + "\\("), space + "::get_" + name + "()("),
    };
  }

  function func(f, info = {}) {
    const notes = [];
    if (!f.p) return { unavailable: "No PC address is known for this function (console build only)." };
    if (f.p < 0x400000) {
      const m = String(f.note || "").match(/^offset in ([\w.-]+\.dll) · (.+?) \[V\]/);
      if (!m) return { unavailable: "This entry is an offset inside a module whose name or type is not recorded well enough." };
      return {
        notes: ["This entry is data, not a function: an offset inside " + m[1] + ", which does not load at a fixed address.",
          "Recorded type: " + m[2] + ". Grade [V]: code and a live value agree.", IN_PROCESS.replace("call it", "use it directly")],
        blocks: [{ title: "Resolve the address at run time", code:
          "#include <windows.h>\n#include <cstdint>\n\nnamespace " + space + " {\n\n" +
          "inline constexpr std::uintptr_t " + f.n + "_offset = " + hex(f.p, 6) + "; // " + m[2] + "\n\n" +
          "// nullptr until the module is loaded\n" +
          "[[nodiscard]] inline void* " + f.n + "_address() noexcept\n{\n" +
          "    const auto module = reinterpret_cast<std::uintptr_t>(GetModuleHandleW(L\"" + m[1] + "\"));\n" +
          "    return module ? reinterpret_cast<void*>(module + " + f.n + "_offset) : nullptr;\n}\n\n" +
          "} // namespace " + space }],
      };
    }
    if (!f.x) {
      let why;
      if (/^(EAX|EDX|Plain)/.test(f.cw || "")) why = "It was checked by hand, but the page holds no function type to copy. The record says: " + f.cw;
      else if (/registers/.test(f.cw || "") || info.thunk) {
        why = "It takes values in registers whose meanings have not been checked, so there is no safe C++ function type." +
          (info.thunk ? " The Call skeleton section holds the untested inline-assembly starting point." : "");
      } else {
        why = "The knowledge base has no checked call type for this function, and one is not guessed from the decompiled signature." +
          (f.cw ? " The record says: " + f.cw : "");
      }
      return { unavailable: why };
    }
    const made = callExample(f);
    if (!made) return { unavailable: "The page's call example is in a form that cannot be turned into a wrapper safely." };

    if (f.note) notes.push("Checked, as recorded: " + f.note + ".");
    else notes.push("Not verified in the game. The address and the function type come from static analysis.");
    if (f.q === "low") notes.push("Weak name match: the function may not be what its name says.");
    else if (f.q && f.q !== "checked") notes.push("The name is a " + f.q + " match, which is a lead and not proof.");
    notes.push(IN_PROCESS);
    notes.push("Adapter needed: a build check, a place to call from on the right game thread (which thread is not recorded)" +
      (made.declared.length ? ", and real layouts for the types declared here (see their structure pages)." : "."));
    notes.push("Needs the Windows SDK and a 32-bit MSVC build with /std:c++20.");
    return {
      notes,
      blocks: [
        { title: "1. Check the build (once, at start-up)", code: adapter() },
        { title: "2. Declare the function", code: made.wrapper },
        { title: "3. Call it", code: made.use },
      ],
    };
  }

  // ---- structures: offsets established on the PC, and no others ------------------------------
  function struct(s) {
    // full layouts: status V. Partial layouts: seen in game (L) or in the game's field table (T).
    const known = s.w
      ? s.m.filter((m) => m[3] === "L" || m[3] === "T").map((m) => [m[0], m[2], m[1]])
      : s.m.filter((m) => m[4] === "V" && m[3] !== null).map((m) => [m[0], m[3], m[1]]);
    if (!known.length) {
      return { unavailable: "No member of this structure has an offset established on the PC." };
    }
    const seen = new Set();
    const rows = [];
    for (const [member, offset, about] of known) {
      let id = String(member).replace(/\W+/g, "_").replace(/^(\d)/, "_$1");
      while (seen.has(id)) id += "_";
      seen.add(id);
      const tail = String(about || "").replace(/\$[0-9A-F]{32}/g, "(unnamed)").replace(/\s+/g, " ").trim();
      rows.push("inline constexpr std::size_t " + id + " = " + hex(offset) + ";" +
        (tail ? " // " + tail.replace(/\\+$/, "") : ""));
    }
    const ns = space + "::" + String(s.n).replace(/\W+/g, "_") + "_offsets";
    return {
      notes: ["Only the " + rows.length + " members whose PC offset is established are listed; the rest are left out on purpose.",
        "Works in-process (read through a pointer) or externally (add the offset to an address read from the other process).",
        "Where a base pointer comes from is game-specific: your adapter has to supply it."],
      blocks: [
        { title: "Offsets", code: "#include <cstddef>\n\nnamespace " + ns + " {\n\n" + rows.join("\n") + "\n\n} // namespace " + ns },
        { title: "Read a member, in-process or external", code:
          "#include <windows.h>\n#include <cstddef>\n#include <cstring>\n#include <optional>\n#include <type_traits>\n\n" +
          "// in-process: object is a valid pointer inside the game\n" +
          "template <class T> requires std::is_trivially_copyable_v<T>\n" +
          "[[nodiscard]] T read_member(const void* object, std::size_t offset) noexcept\n{\n" +
          "    T value;\n" +
          "    std::memcpy(&value, static_cast<const std::byte*>(object) + offset, sizeof value);\n" +
          "    return value;\n}\n\n" +
          "// external: process was opened with PROCESS_VM_READ, object is an address in it\n" +
          "template <class T> requires std::is_trivially_copyable_v<T>\n" +
          "[[nodiscard]] std::optional<T> read_member(HANDLE process, std::uintptr_t object, std::size_t offset) noexcept\n{\n" +
          "    T value;\n    SIZE_T got = 0;\n" +
          "    const auto* from = reinterpret_cast<const void*>(object + offset);\n" +
          "    if (!ReadProcessMemory(process, from, &value, sizeof value, &got) || got != sizeof value)\n" +
          "        return std::nullopt;\n    return value;\n}" },
      ],
    };
  }

  // ---- globals -------------------------------------------------------------------------------
  function global(g) {
    if (!g.p) return { unavailable: "No PC address is known for this global." };
    if (g.p < 0x400000) return { unavailable: "The address is an offset inside a module that is not named in this record." };
    const id = String(g.n).replace(/\W+/g, "_").replace(/^(\d)/, "_$1");
    return {
      notes: ["Address from: " + g.src + ". Not verified in the game by this page." +
        (g.t ? " The declaration above is what is recorded; give T a matching layout." : " No type is recorded: choosing T is up to you."),
      "Run the build check for this game first (see any function's integration panel)."],
      blocks: [{ title: "Read it, in-process or external", code:
        "#include <windows.h>\n#include <cstdint>\n#include <cstring>\n#include <optional>\n#include <type_traits>\n\n" +
        "namespace " + space + " {\n\n" +
        "inline constexpr std::uintptr_t " + id + "_address = " + hex(g.p, 8) + ";\n\n" +
        "// in-process\n" +
        "template <class T> requires std::is_trivially_copyable_v<T>\n" +
        "[[nodiscard]] T read_" + id + "() noexcept\n{\n    T value;\n" +
        "    std::memcpy(&value, reinterpret_cast<const void*>(" + id + "_address), sizeof value);\n" +
        "    return value;\n}\n\n" +
        "// external: process was opened with PROCESS_VM_READ\n" +
        "template <class T> requires std::is_trivially_copyable_v<T>\n" +
        "[[nodiscard]] std::optional<T> read_" + id + "(HANDLE process) noexcept\n{\n" +
        "    T value;\n    SIZE_T got = 0;\n" +
        "    const auto* from = reinterpret_cast<const void*>(" + id + "_address);\n" +
        "    if (!ReadProcessMemory(process, from, &value, sizeof value, &got) || got != sizeof value)\n" +
        "        return std::nullopt;\n    return value;\n}\n\n" +
        "} // namespace " + space }],
    };
  }

  return { func, struct, global };
};
