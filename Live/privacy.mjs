// Android and the public page use the same policy text. Do not invent
// publisher details on a developer's behalf or bundle a private contact file.
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
export function privacy(publisher){
  let contact='<p><strong>本地试用版</strong>　尚未配置公开开发者名称和联系邮箱，仅供测试。</p>';
  if(publisher){
    const {name,email}=publisher;
    assert(typeof name==='string'&&name.trim()&&name.length<=120,'Missing public developer name');
    assert(typeof email==='string'&&/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email),'Missing public contact email');
    contact='<p>开发者　'+escape(name.trim())+'<br>隐私与支持邮箱　'+escape(email)+'</p>';
  }
  const article=`<article class="policy">
<h1>望远隐私政策</h1>
<p>更新及生效日期　2026 年 12 月 18 日</p>
${contact}
<p>本政策适用于「望远」Android 应用（cn.farview.discover）。你无需注册账号。应用不含广告，不申请互联网权限。你拒绝后仍可浏览首页风景、隐私政策和摄影许可。本机记住你的隐私选择和相机拒绝时间，拒绝后 48 小时内不再弹出相机权限申请。</p>
<h2>拍照与发现簿</h2>
<p>你选择拍摄并授权<strong>相机</strong>后，望远使用后置镜头预览并拍摄远景和特写，用于在本机识别物体、生成观察题和制作短片。拒绝授权将无法拍摄，不影响浏览已保存的内容。取景期间，应用会在本机通过系统方向传感器判断横拍或竖拍，以便保存方向正确的照片和短片。原始传感器读数不保存、不上传。我们不读取系统相册，不录音。</p>
<p><strong>照片和视频可能包含人脸、住址等私人信息。</strong>请留意取景范围，尊重他人隐私。应用不进行人脸身份识别。发现簿保留照片、缩略图、拍摄时间、倍率、远景圈选区域、特写主体区域、两张照片的匹配结果、问题及选择、标题、地点和制作的短片。首次拍摄成功即保存照片，退出答题不会删除这次记录。</p>
<h2>可选的拍摄地点</h2>
<p>只有你单独同意并授予<strong>大致位置</strong>权限后，望远才会在拍完远景返回应用时，在前台通过 Android 位置服务获取一次大致位置，用来填写拍摄地点。拒绝或跳过仍可拍摄、手填地点、制作及分享短片。我们不申请精确或后台位置权限。</p>
<p>系统定位和地址解析服务（LocationManager、Geocoder）由设备系统提供，可能联网处理大致坐标以返回地名。发现簿保存地名，解析失败时可能记录保留两位小数的大致坐标。<strong>地点和时间结合可能透露你的活动范围。</strong>你可以随时修改或清空地点。</p>
<h2>本机识别与外部服务</h2>
<p>系统 WebView 通过微软的 ONNX Runtime Web 1.22.0 运行 Ultralytics 的 YOLOv8n-OIV7 模型。模型与运行库随应用提供。望远在本机处理照片及局部像素，圈选目标、生成问题并比较远景与特写。应用禁止 WebView 访问网络，不向模型或运行库提供方上传照片、位置或使用指标。提供方的隐私说明见 https://www.ultralytics.com/privacy 和 https://privacy.microsoft.com/zh-cn/privacystatement 。</p>
<p>仅当你使用系统分享或保存功能时，所选接收应用或存储服务才会取得短片，并按其自身规则处理。<strong>短片包含画面及你确认的标题</strong>，不会另加地点、坐标或答题记录。若把地址写入标题或拍入画面，接收方仍可看到。请核对内容与接收方后再操作。</p>
<h2>保存期限与管理方式</h2>
<p>记录保存在本机应用私有目录，不同步至我们的服务器。打开「发现簿」，选择一条记录后点「编辑」，可改标题、地点或删除整条记录。清除应用数据或卸载也会移除本机记录。为分享或导出生成的临时副本在超过 24 小时后，于已同意政策的下一次启动或重新同意时清理。你已另存或发出的文件需到相应位置管理。</p>
<p>打开「发现簿」中的「关于望远」，可在「权限管理」中前往系统设置更改权限，也可选择「撤回同意」。撤回后停止新的处理，已存记录保留在本机，再次同意后可查看或管理。撤回不影响此前经同意的处理。</p>
<h2>未成年人、政策更新与联系</h2>
<p>未满十四周岁的用户应由监护人阅读本政策并同意后使用。监护人可以按上述方式管理本机资料。若个人信息处理方式发生变化，应用会在启用新规则前请你重新确认。</p>
<p>如需咨询、投诉或行使个人信息权利，请通过本页所列开发者联系方式说明需求。请勿发送证件、密码或私人照片。由于应用数据只在你的设备中，开发者无法远程读取或恢复你的记录。</p>
</article>`;
  const css=`.policy{font:15px/1.85 system-ui,sans-serif;color:#292b2a;overflow-wrap:anywhere;user-select:text}
.policy h1,.policy h2{font-family:"Songti SC",serif;line-height:1.45;color:#191d21}
.policy h1{font-size:25px;margin:0 0 12px}.policy h2{font-size:18px;margin:25px 0 8px}.policy p{font-size:15px;color:inherit;margin:10px 0}`;
  const html='<!doctype html><html lang="zh-Hans"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>望远隐私政策</title><style>body{background:#faf8f3;max-width:700px;margin:auto;padding:36px 6vw 80px}'+css+'</style></head><body>'+article+'</body></html>';
  return {article,css,html,version:createHash('sha256').update(article).digest('hex')};
}
