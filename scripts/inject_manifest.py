"""
用 LIEF 1.0 向 PE exe 注入 RT_MANIFEST 资源（Common-Controls v6）。
修复交叉编译时 windres 缺失导致 manifest 未嵌入，
Win11 运行报"无法定位程序输入点 TaskDialogIndirect"的问题。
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

def main():
    exe_path = Path(sys.argv[1])
    print(f"[*] Loading {exe_path}")
    binary = lief.parse(str(exe_path))
    if binary is None:
        print("[!] Failed to parse PE")
        sys.exit(1)

    # 构建四层资源树: Root -> RT_MANIFEST(24) -> ID(1) -> Lang(1033)
    data_node = lief.PE.ResourceData(bytearray(MANIFEST.encode('utf-8')), 65001)
    data_node.id = 1033

    id_node = lief.PE.ResourceDirectory(1)
    id_node.add_child(data_node)

    type_node = lief.PE.ResourceDirectory(24)
    type_node.add_child(id_node)

    # 根节点（id 在 PE 资源根目录中无意义）
    root_node = lief.PE.ResourceDirectory()
    root_node.add_child(type_node)

    # 设置资源树
    binary.set_resources(root_node)
    print("[*] Resource tree set with RT_MANIFEST")

    # 写入
    output = exe_path.with_suffix('.manifested.exe')
    config = lief.PE.Builder.config_t()
    config.resources = True
    builder = lief.PE.Builder(binary, config)
    builder.build()
    builder.write(str(output))
    print(f"[*] Written to {output}")

    # 验证
    verify = lief.parse(str(output))
    rm = verify.resources_manager
    if rm.has_manifest:
        print(f"[+] Verified: manifest present")
        print(f"[+] Manifest preview: {rm.manifest[:80]}...")
    else:
        print("[!] WARNING: manifest not found in output!")
        sys.exit(1)

    output.replace(exe_path)
    print(f"[+] Done: {exe_path} ({exe_path.stat().st_size} bytes)")

if __name__ == '__main__':
    main()
