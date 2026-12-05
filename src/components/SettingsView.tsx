import { Check, FolderTree, HardDrive, Info, LockKeyhole, ShieldCheck } from 'lucide-react';
import { version as appVersion } from '../../package.json';
import { isDesktop } from '../lib/api';

export function SettingsView() {
  return (
    <div className="settings-view">
      <div className="settings-title">
        <h2>简单，安心，恰到好处</h2>
        <p>首版采用以下默认规则，让每次整理的行为清晰可预期。</p>
      </div>
      {[
        {
          icon: LockKeyhole,
          title: '本地与隐私',
          description: '无需登录，不上传照片、视频或元数据。',
          rows: [
            '所有媒体处理在本机完成',
            '缩略图与索引存放在应用数据目录',
            '导出的报告包含本地路径，请妥善保存',
          ],
        },
        {
          icon: ShieldCheck,
          title: '原件保护',
          description: '默认复制归档，不修改或删除来源素材。',
          rows: ['日期修改仅保存到索引', '相似图片不自动删除', '有关联组件的重复项全部保留'],
        },
        {
          icon: FolderTree,
          title: '归档规则',
          description: '普通目录结构，离开本软件也能正常使用。',
          rows: [
            '按拍摄地原始年月：年 / 年-月',
            '缺少可靠日期：日期待确认',
            '文件同名但内容不同：追加标识，禁止覆盖',
          ],
        },
        {
          icon: HardDrive,
          title: '格式与播放',
          description: '预览能力与原样保留能力分别处理。',
          rows: [
            'JPEG、PNG、WebP 等常见图片内置缩略图',
            '视频封面与元数据增强需要本机 FFmpeg / ffprobe',
            'HEIC/RAW、HEVC 等受解码器支持限制；无法预览仍保留原件',
          ],
        },
      ].map((section) => (
        <section className="settings-card" key={section.title}>
          <span>
            <section.icon size={21} />
          </span>
          <div>
            <h3>{section.title}</h3>
            <p>{section.description}</p>
            {section.rows.map((row) => (
              <div className="setting-row" key={row}>
                <Check size={13} />
                {row}
              </div>
            ))}
          </div>
        </section>
      ))}
      <div className="version-note">
        <Info size={15} />
        <span>
          拾光媒体库 {appVersion} · {isDesktop ? '桌面版本' : '浏览器界面预览'} · 精确去重与归档
        </span>
      </div>
    </div>
  );
}
