# 模型、依赖与数据来源

[MIT 许可证](LICENSE) 仅适用于本仓库的原创代码和文档。第三方权重、依赖包、图片和数据仍适用各自的许可条件。仓库不附带这些文件。下载和使用前请核实上游条款。

## YOLOX-S

- [YOLOX 项目](https://github.com/Megvii-BaseDetection/YOLOX) 与 [OpenCV Zoo 部署示例](https://github.com/opencv/opencv_zoo/tree/main/models/object_detection_yolox) 标注 Apache-2.0。
- [OpenCV ONNX 权重固定版本](https://huggingface.co/opencv/object_detection_yolox/tree/78c368f74ce73ee28fc7a1be418a598c71b58b52) 中的 `object_detection_yolox_2022nov.onnx` 与 YOLOX 官方发行版 0.1.1rc0 的 `yolox_s.onnx` 在本机核对为相同字节。
- SHA-256 为 `c5c2d13e59ae883e6af3b45daea64af4833a4951c92d116ec270d9ddbe998063`。

## 可选 YOLOX-L

[YOLOX 0.1.1rc0](https://github.com/Megvii-BaseDetection/YOLOX/releases/tag/0.1.1rc0) 发布的 `yolox_l.onnx` 不会自动下载。下载后可放入 `models/`。本机计算的 SHA-256 为 `7860ae79de6c89a3c1eb72ae9a2756c0ccfbe04b7791bb5880afabd97855a411`，此值用于一致性检查。

可选的 [CrowdSim2 仿真图序](https://doi.org/10.5281/zenodo.7262220) 由数据集发布方提供，请保留来源和相应署名。仓库不含图片及标注。

## Python 依赖

安装版本见 [requirements.txt](requirements.txt)。[ONNX Runtime](https://github.com/microsoft/onnxruntime) 提供本机推理，[NumPy](https://numpy.org/) 处理矩阵，[Pillow](https://python-pillow.org/) 解码图片。下载器只按 [prepare_models.py](prepare_models.py) 中指定的地址获取文件，并核对 SHA-256。
