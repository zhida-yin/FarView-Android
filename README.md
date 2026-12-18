# 望远 · FarView for Android

站在江边，你能看清对岸的船吗？先拍下远景，抬头看看白色椭圆里的细节，回答两道题，再拍一张特写。望远会把两次实拍合成一段 6 秒短片。

**0.2.9** · Android 9 及以上 · 简体中文 · 本机识别 · 无需注册

## 使用

- 用 1× 镜头拍一张远景。应用优先寻找小而清晰的主体，每张照片最多选择两处。轻点照片可以换目标。
- 从类别、颜色、形状、自然或人工、是否移动中选择适用的两道观察题。动静由人观察，单张照片无法判断物体是否正在移动。
- 对准目标再拍一次。支持的设备默认使用 4×，可选倍率随相机能力变化。确认以特写为依据的标题和地点，再保存照片或制作短片。
- 在「发现簿」回看照片和视频。横版和竖版短片分别输出 1280×720 和 720×1280 的静音 MP4。

[使用说明和照片署名](Android/试玩说明.md) · [圈选、出题与实测](Android/圈选与实测.md) · [构建与模型导出](Android/Tools.md)

## 本地构建

在 macOS 上准备 Node.js 22 和完整的 JDK 17 或更高版本。以下命令在仓库根目录运行。首次构建需要联网下载工具及 ONNX Runtime Web，脚本会校验下载文件的 SHA-256。

```sh
export JAVA_HOME_OVERRIDE="$(/usr/libexec/java_home)"
bash Android/fetch-tools.sh
node Live/build.mjs
bash Android/build.sh
node Live/check.mjs
```

输出文件为 `dist/FarView.apk`。每个干净的构建目录会生成自己的本地签名。请勿用自行构建的 APK 覆盖不同证书签名的应用，也请先备份重要记录。卸载会删除应用私有目录中的照片和短片。

## 代码与数据

- [Android](Android/) 使用 Camera2、MediaCodec 和系统 WebView，负责实拍、视频编码、分享、权限管理及本地存储。
- [Live](Live/) 包含应用界面、模型推理、重叠裁切、圈选、出题和视频构图。内置的 ONNX 模型同时处理远景和特写。
- 应用不申请互联网权限。照片、识别和短片制作都在设备上完成。可选的地名填写使用 Android 系统定位与地址解析服务，系统服务可能联网。用户主动导出或分享时，所选应用可读取相应短片。

## 许可

望远 Android 应用的原创代码以 [GNU Affero General Public License v3.0](LICENSE)（AGPL-3.0-only）发布，不提供任何担保。版权归各贡献者所有。随附的第三方代码、模型、字体和照片保留各自的版权与许可。

- 远景及特写检测使用 [Ultralytics YOLOv8n-OIV7](https://github.com/ultralytics/ultralytics/tree/v8.3.200)，采用 [AGPL-3.0](Live/assets/Ultralytics-AGPL-3.0.txt)。[构建文档](Android/Tools.md) 列出原始权重、摘要、导出参数和依赖版本。
- ONNX Runtime Web 1.22.0 使用 [MIT 许可](Live/assets/ORT-MIT.txt)，另见[第三方声明](Live/assets/ORT-ThirdPartyNotices.txt)。
- Noto Serif SC 字体子集使用 [SIL OFL](Live/assets/OFL.txt)。六张封面照片按各自许可裁切并缩放，详见[摄影者、原图和许可清单](Live/assets/places.json)。应用图标采用 AI 生成的梯田图。
