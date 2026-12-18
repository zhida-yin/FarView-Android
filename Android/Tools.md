# 望远 Android 安装包与应用包构建

在 macOS 的仓库根目录执行以下命令。脚本在本项目的 `.work/android/` 中准备工具与测试签名，不会修改系统 JDK 或 Android SDK。

## 准备工具

使用包含 `java`、`javac` 和 `keytool` 的完整 JDK。可使用已有的 JDK 17 或更新版本。本机验证环境为 Apple Silicon 和 JetBrains Runtime 25.0.2。若已有 JDK 放在 `.work/android/jdk` 下，脚本会直接使用。

```sh
export JAVA_HOME_OVERRIDE="$(/usr/libexec/java_home)"
bash Android/fetch-tools.sh
```

也可以把 `JAVA_HOME_OVERRIDE` 指到本机 IDE 的运行时目录，例如 `/Applications/GoLand.app/Contents/jbr/Contents/Home`。构建依赖 macOS 随附的 shell、curl、zip、unzip、base64、openssl 和 shasum。

下载脚本从 [Google Maven](https://maven.google.com/) 取得 AAPT2 8.7.3-12006047 的 macOS 版本、R8 8.7.18 中的 D8 和 apksig 8.7.3。编译使用 [Android SDK Platform 36 r02](https://dl.google.com/android/repository/platform-36_r02.zip)。Play 应用包使用 [bundletool 1.18.3](https://github.com/google/bundletool/releases/tag/1.18.3)。脚本校验下载文件的 SHA-256。Apple Silicon 环境若缺少 jarsigner，脚本会额外准备一份 [Temurin 21](https://github.com/adoptium/temurin21-binaries/releases/tag/jdk-21.0.13.1%2B2)，也可以用环境变量 `JARSIGNER_OVERRIDE` 指定本地工具路径。若仓库内容变化，请先核实来源及变更原因，再决定是否更新固定校验值。

## 构建和检查

先用 Node.js 22 生成应用资源，再编译 Android 安装包。模型和运行库作为单独的只读文件放在 `Android/assets/`。构建脚本校验模型和 ONNX Runtime Web 1.22.0 的 SHA-256。首次构建从 npm 下载运行库，之后复用本地缓存。模型固定为 `Live/assets/yolov8n-oiv7.onnx`，运行时无需网络。

[原始权重](https://github.com/ultralytics/assets/releases/download/v8.3.0/yolov8n-oiv7.pt) 的 SHA-256 为 `3851dfbf39ed2a076b1f39215cc22dba64eb5646f282bf964703785b0bed6a41`。随包版本由 Ultralytics 8.3.200、PyTorch 2.7.1、ONNX 1.17.0 在 CPU 上导出。对应的导出参数如下。

```python
from ultralytics import YOLO
YOLO('yolov8n-oiv7.pt').export(format='onnx', device='cpu', opset=17, batch=1,
    imgsz=640, dynamic=False, simplify=False, half=False, nms=False)
```

普通构建直接使用已导出的 ONNX 文件。重新导出可能改变元数据和校验值，更换前应复核类别编号、输入输出尺寸及同一批照片的结果。模型许可见[第三方许可说明](../README.md#许可)。

```sh
node Live/build.mjs
bash Android/build.sh
node Live/check.mjs
```

脚本将应用源码编译为 Java 8 字节码，在本机运行倍率筛选、横竖拍方向和隐私测试，再由 D8 将应用代码转为 DEX，使用 AAPT2 打包资源并压缩 HTML。签名工具 `Android/BuildSigner.java` 仅参与打包，不会进入 APK。脚本验证签名、证书、压缩文件完整性、包名、启动 Activity 和 SDK 级别，最后输出 `dist/FarView.apk` 及其 SHA-256。

包名为 `cn.farview.discover`，最低 API 28（Android 9），目标 API 36。构建验证不能代替在手机上测试摄像头、识别和视频播放。

## 生成 Google Play 应用包

本地试用构建不会自动填充个人信息。运行以下命令可同时生成 `dist/FarView.apk` 和 `dist/FarView.aab`，校验签名、包名、目标 API 以及两种包内的代码和资源是否一致。

```sh
node Live/build.mjs
bash Android/build.sh --bundle
node Live/check.mjs --bundle
```

商店构建需在不纳入版本控制的 `.work/publisher.json` 中填写两个字符串字段 `name` 和 `email`。使用已确认可以公开的开发者名称和支持邮箱。以下命令只在本机生成文件。

```sh
node Live/build.mjs --store
bash Android/build.sh --bundle
node Live/check.mjs --bundle --store
```

应用内隐私正文与 `dist/privacy.html` 由同一模板生成。正文变更后应用会重新征求用户同意。填写公开资料、核实生效日期并将网页部署到可公开访问的稳定网址后，才适合在商店填写该网址。构建脚本不会发布页面或上传文件。

## 保留测试签名

首次运行会在 `.work/android/signing/` 中生成 3072 位 RSA 测试密钥和独立随机口令。后续构建自动沿用。请将整个 `signing` 目录单独安全备份，避免公开或提交到 Git。更换 Mac 且需要更新已安装的测试包时，先把原签名资料安全恢复到同一相对路径，保留私密权限。另一个新证书签出的同包名应用无法直接覆盖原安装。
