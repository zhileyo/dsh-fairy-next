"""一键部署的推理资源准备；由插件通过 uv 管理的 Python 调用。"""
import json
import os
from pathlib import Path
import shutil
import zipfile

from huggingface_hub import hf_hub_download, snapshot_download
import imageio_ffmpeg
import nltk
import yaml
import fast_langdetect.infer as langdetect
import resampy
import matplotlib
import torch

root = Path.cwd()
models = root / "GPT_SoVITS" / "pretrained_models"
snapshot_download(
    "lj1995/GPT-SoVITS",
    revision="8f8857563c040d542de108a2c18b0425abd6c9c5",
    local_dir=models,
    allow_patterns=[
        "chinese-roberta-wwm-ext-large/*",
        "chinese-hubert-base/*",
        "gsv-v2final-pretrained/s1bert25hz-5kh-longer-epoch=12-step=369668.ckpt",
        "gsv-v2final-pretrained/s2G2333k.pth",
    ],
)
archive = hf_hub_download(
    "XXXXRT/GPT-SoVITS-Pretrained",
    "G2PWModel.zip",
    revision="0c47645e02a7bc3688d7b263b0042c81e3cd82cd",
)
text = root / "GPT_SoVITS" / "text"
with zipfile.ZipFile(archive) as package:
    # 模型归档也需要限制路径，避免下载内容写到引擎目录之外。
    for entry in package.infolist():
        target = (text / entry.filename).resolve()
        if not target.is_relative_to(text.resolve()):
            raise RuntimeError("G2PW 归档包含非法路径")
    package.extractall(text)
if not (text / "G2PWModel" / "g2pW.onnx").is_file():
    raise RuntimeError("G2PW 归档布局与预期不同")
language_cache = models / "fast_langdetect"
language_cache.mkdir(exist_ok=True)
print("准备文本语言识别模型…", flush=True)
langdetect.LangDetector(langdetect.LangDetectConfig(cache_dir=str(language_cache))).detect(
    "这是中文部署测试。", model="full"
)
runtime = root / "runtime"
runtime.mkdir(exist_ok=True)
# 当前上游 api_v2 在所有平台都使用这个绝对路径。
shutil.copy2(imageio_ffmpeg.get_ffmpeg_exe(), runtime / "ffmpeg.exe")
os.chmod(runtime / "ffmpeg.exe", 0o755)
for resource in ["averaged_perceptron_tagger", "averaged_perceptron_tagger_eng", "cmudict"]:
    if not nltk.download(resource, download_dir=str(runtime / "nltk_data"), raise_on_error=True):
        raise RuntimeError(f"下载 {resource} 失败")
custom = {
    "device": "cuda" if os.getenv("FAIRY_TTS_DEVICE") == "cuda" and torch.cuda.is_available() else "cpu",
    "is_half": os.getenv("FAIRY_TTS_DEVICE") == "cuda" and torch.cuda.is_available(),
    "version": "v2",
    "bert_base_path": str(models / "chinese-roberta-wwm-ext-large"),
    "cnhuhbert_base_path": str(models / "chinese-hubert-base"),
    "t2s_weights_path": str(models / "gsv-v2final-pretrained/s1bert25hz-5kh-longer-epoch=12-step=369668.ckpt"),
    "vits_weights_path": str(models / "gsv-v2final-pretrained/s2G2333k.pth"),
}
(root / "fairy-infer.yaml").write_text(yaml.safe_dump({"custom": custom}), encoding="utf-8")
print(json.dumps({"prepared": True, "device": "cpu", "sampleRate": 32000}), flush=True)
