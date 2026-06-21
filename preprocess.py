# -*- coding: utf-8 -*-
"""
双击运行：输入 PDF 路径，自动生成 JSON 到 data/ 目录
"""
import sys, os, subprocess
from pathlib import Path

def main():
    print()
    print("=" * 40)
    print("  PDF Preprocessor")
    print("=" * 40)
    print()
    print("  Drag PDF file here, then press Enter:")
    print()

    pdf_input = input("  > ").strip().strip('"').strip("'")

    if not pdf_input:
        print("  No input. Exiting.")
        return

    if not os.path.exists(pdf_input):
        print(f"  File not found: {pdf_input}")
        return

    pdf_path = Path(pdf_input)
    if pdf_path.suffix.lower() != '.pdf':
        print(f"  Error: 请输入 PDF 文件，而不是 {pdf_path.suffix} 文件！")
        print()
        input("  Press Enter to exit...")
        return
        
    script_dir = Path(__file__).parent
    data_dir = script_dir / "data"
    data_dir.mkdir(exist_ok=True)

    out_path = data_dir / (pdf_path.stem + ".json")
    build_script = script_dir / "scripts" / "build_from_pdf.py"

    if not build_script.exists():
        print(f"  Script not found: {build_script}")
        return

    print()
    print(f"  Input:  {pdf_path}")
    print(f"  Output: {out_path}")
    print()
    print("  Processing...")
    print()

    result = subprocess.run(
        [sys.executable, "-X", "utf8", str(build_script),
         "--pdf", str(pdf_path), "--out", str(out_path)],
        cwd=str(script_dir)
    )

    print()
    if result.returncode == 0:
        print("=" * 40)
        print(f"  Done! Refresh App to see new article.")
        print(f"  Output: {out_path}")
        print("=" * 40)
    else:
        print("  Error occurred. Check output above.")

    print()
    input("  Press Enter to exit...")


if __name__ == "__main__":
    main()
