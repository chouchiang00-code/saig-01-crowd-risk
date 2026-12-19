# 江岸 · 大客流风险识别与预警

[SQLite 数据库版启动与数据说明](DATABASE.md)

**SAIG #01 · 基于 v1.2.2 的独立开源版**　|　Python 3.12　|　本机离线运行　|　[MIT](LICENSE)

导入一张图片，查看区域人数、热力图和四级风险提示。选取同一视角的连续图片后，可以画出有方向的出入口线，复核进出次数和未来十分钟趋势。

## 快速启动

在 Windows x64 上安装 Python 3.12，在仓库目录打开 PowerShell。首次准备需要获取依赖和模型。已有权重可直接放到 `models/` 或按下文设置环境变量，跳过下载命令。

```powershell
py -3.12 prepare_models.py --download
.\install.cmd
.\start.cmd
```

如使用 uv，可将第一行换为 `uv run --no-project --python 3.12 prepare_models.py --download`。安装脚本创建独立的 `.venv`，验证文件哈希并检查模型加载。重复执行下载命令会复用校验通过的文件，遇到校验失败将保留原文件并报错。

日常使用只需 `.\start.cmd`。程序只监听本机，默认打开 [http://127.0.0.1:8001](http://127.0.0.1:8001/)。端口占用时查看终端打印的实际地址，也可以运行 `.\start.cmd --port 0`。按 Ctrl+C 停止服务。

## 使用方法
1. 点击 **导入图片**，选择已获授权的 JPG、PNG、BMP 或静态 WebP。单图不超过 20 MB、2400 万像素。
2. 在画面上画多边形，按人员框底边中点统计区域内人数。切换热力图，调整三个递增的密度阈值，等于阈值时进入较高一级。这里的密度为人数除以选区占整幅画面的面积比例，未做实际地面面积标定。
3. 选择 **连续图片**，填写实际等距采样间隔，按文件名自然顺序导入最多 150 张同机位图片。变间隔或缺帧请分组处理。
4. 标记出入口方向，查看匿名短时位置的过线记录。没有足够的时间序列时不生成预测。趋势是短期外推，不能替代现场判断。

启动时自动创建 `state/crowd01.sqlite3`。阈值和人工复核记录保存在这个库中。旧版 `reviews.jsonl` 按编号补入，旧版 `levels.json` 仅在比库中设置更新时导入。原文件保留。图片在内存中处理。可用 `SAIG01_STATE` 更换记录目录。只有配置了兼容的本地样例图序时才提供样例试跑。

## 运行选项

- `SAIG_MODEL_ROOT` 指向包含 YOLOX-S 的公共目录，也可用 `SAIG01_MODEL` 指向单个权重文件。
- Windows x64 默认尝试 DirectML 设备 0。`SAIG01_DEVICE=1` 可选择另一块显卡，`SAIG01_DEVICE=cpu` 强制 CPU。请按启动日志确认实际设备。
- DirectML 路径支持重叠分块检测。可另行准备 `yolox_l.onnx`，通过 `SAIG01_LARGE` 指定文件，或设置 `SAIG01_MODE=s` 只使用 S 模型。
- 目标很小或相互遮挡时容易少计，跨线也可能因关联中断而漏计。界面显示模型耗时和显示耗时，需用目标场景分别评估速度与误差。

## 离线部署

在相同平台、架构和 Python 版本的联网环境中运行 `py -3.12 -m pip download -r requirements.txt -d wheels`，按[模型来源与校验值](THIRD_PARTY.md) 准备模型。将源码、`wheels/` 与 `models/` 放到装好 Python 3.12 的目标机器，执行 `.\install.cmd --offline` 和 `.\start.cmd`。图片、索引和运行记录都只保存在本机，使用时无需联网。

也可用已有的 Python 3.12 环境安装 `requirements.txt` 后运行 `python server.py --check` 和 `python server.py --open`。公开源码不依赖比赛原始数据，不提供第三方权重、样例图片、测评答案或本机缓存。

## 自测

```powershell
node tests/logic_test.js
```

需要 Node.js。覆盖选区、阈值边界、折返、抖动、重复帧、长间隔以及预测条件。 这些测试仅验证程序逻辑。使用授权图片另外验证模型推理、准确率和耗时。

## 数据边界

仅处理已获授权的图片。结果供人工复核，不做人脸识别、身份比对或自动处置。请勿把图片、导出文件、模型或运行记录提交到仓库。原创代码采用 [MIT 许可证](LICENSE)，第三方材料见 [来源说明](THIRD_PARTY.md)。

## 本机数据库检查

启动后自动创建 `state/crowd01.sqlite3`。准备好上述运行环境后，在仓库根目录运行 `python check_database.py`，用临时库检查业务读写和 SQLite 完整性。测试不会写入正式数据目录。
