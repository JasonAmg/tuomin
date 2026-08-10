"""
后处理 PE exe：
1. 注入 RT_MANIFEST(24) - Common-Controls v6 manifest（修复 TaskDialogIndirect 找不到）
2. 注入 RT_RCDATA(10) id=102 - WebView2Loader.dll 字节（运行时释放到 exe 同目录）
最终生成单文件 exe，无需额外 dll。
"""
import lief
import sys
from pathlib import Path

MANIFEST = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0">
  <dependency>
    <dependentAssembly>
      <assemblyIdentity
        type="win32"
        name="Microsoft.Windows.Common-Controls"
        version="6.0.0.0"
        processorArchitecture="*"
        publicKeyToken="6595b64144ccf1df"
        language="*"
      />
    </dependentAssembly>
  </dependency>
</assembly>
"""

def build_resource_tree(manifest: bytes, dll_bytes: bytes):
    """构建 PE 资源树: Root -> [RT_MANIFEST(24)->ID(1)->Lang(1033), RT_RCDATA(10)->ID(102)->Lang(1033)]"""
    root = lief.PE.ResourceDirectory()

    # 1. RT_MANIFEST (type=24)
    manifest_data = lief.PE.ResourceData(bytearray(manifest), 65001)
    manifest_data.id = 1033
    manifest_id = lief.PE.ResourceDirectory(1)
    manifest_id.add_child(manifest_data)
    manifest_type = lief.PE.ResourceDirectory(24)
    manifest_type.add_child(manifest_id)
    root.add_child(manifest_type)

    # 2. RT_RCDATA (type=10), id=102, lang=1033
    dll_data = lief.PE.ResourceData(bytearray(dll_bytes), 0)
    dll_data.id = 1033
    dll_id = lief.PE.ResourceDirectory(102)
    dll_id.add_child(dll_data)
    dll_type = lief.PE.ResourceDirectory(10)
    dll_type.add_child(dll_id)
    root.add_child(dll_type)

    return root

def main():
    exe_path = Path(sys.argv[1])
    dll_path = Path(sys.argv[2])

    print(f"[*] Loading {exe_path}")
    binary = lief.parse(str(exe_path))
    if binary is None:
        print("[!] Failed to parse PE")
        sys.exit(1)

    dll_bytes = dll_path.read_bytes()
    print(f"[*] DLL: {dll_path} ({len(dll_bytes)} bytes)")

    tree = build_resource_tree(MANIFEST.encode('utf-8'), dll_bytes)
    binary.set_resources(tree)
    print("[*] Resource tree set: RT_MANIFEST + RT_RCDATA(dll)")

    output = exe_path.with_suffix('.bundled.exe')
    config = lief.PE.Builder.config_t()
    config.resources = True
    builder = lief.PE.Builder(binary, config)
    builder.build()
    builder.write(str(output))
    print(f"[*] Written to {output}")

    # 验证
    verify = lief.parse(str(output))
    rm = verify.resources_manager
    print(f"[+] Manifest present: {rm.has_manifest}")
    if rm.has_manifest:
        print(f"[+] Manifest preview: {rm.manifest[:60]}...")

    # 检查 RT_RCDATA
    rsrc = verify.resources
    has_rcdata = False
    for n in rsrc.childs:
        if n.id == 10:  # RT_RCDATA
            has_rcdata = True
            for c in n.childs:
                if c.id == 102:
                    print(f"[+] RT_RCDATA id=102 present")
    if not has_rcdata:
        print("[!] WARNING: RT_RCDATA not found!")

    output.replace(exe_path)
    final_size = exe_path.stat().st_size
    print(f"[+] Done: {exe_path} ({final_size} bytes = {final_size/1024/1024:.1f} MB)")

if __name__ == '__main__':
    main()
