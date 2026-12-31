"""Make the Cloud Run build folder: build/accent-service/ (decision 87).

    python tools/accent-service/prepare.py [--venv C:/DEV/WEB/hashigo/.venv-accent]

Copies the Dockerfile, the pinned requirements, the pipeline's tools and the UniDic
dictionary from the accent venv, so the image holds the dictionary his laptop uses.
"""
import argparse
import os
import shutil

HERE = os.path.dirname(os.path.abspath(__file__))
TOOLS = os.path.dirname(HERE)
ROOT = os.path.dirname(TOOLS)
FILES = ["accent.py", "accent_crosscheck.py", "accent_derive.py", "accent_sentence.py", "accent_answers.py", "accent_service.py"]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--venv", default=os.path.join(ROOT, ".venv-accent"))
    parser.add_argument("--out", default=os.path.join(ROOT, "build", "accent-service"))
    args = parser.parse_args()
    dicdir = os.path.join(args.venv, "Lib", "site-packages", "unidic", "dicdir")
    if not os.path.isdir(dicdir):
        dicdir = os.path.join(args.venv, "lib", "python3.13", "site-packages", "unidic", "dicdir")
    if not os.path.exists(os.path.join(dicdir, "sys.dic")):
        raise SystemExit(f"no UniDic dictionary at {dicdir}")
    shutil.rmtree(args.out, ignore_errors=True)
    os.makedirs(os.path.join(args.out, "tools"))
    for name in ["Dockerfile", "requirements.txt"]:
        shutil.copy2(os.path.join(HERE, name), os.path.join(args.out, name))
    for name in FILES:
        shutil.copy2(os.path.join(TOOLS, name), os.path.join(args.out, "tools", name))
    shutil.copytree(dicdir, os.path.join(args.out, "unidic-dicdir"))
    print(f"ready: {args.out}")


if __name__ == "__main__":
    raise SystemExit(main())
