# OpenList Photo Bed

![Version](https://img.shields.io/badge/version-1.0-blue)
![WordPress](https://img.shields.io/badge/WordPress-6.2+-21759b)
![PHP](https://img.shields.io/badge/PHP-7.4+-777bb4)
![License](https://img.shields.io/badge/license-MIT-green)

给WordPress对接OpenList当图床用的轻量插件。

不想装那种接管WP媒体库、改数据库、卸了之后文章全裂图的图床插件，也不想让PHP在低配服务器上干压缩、加水印这种吃CPU吃内存的活，所以写了这个：

- **零依赖，随时能删**：不碰WordPress原生媒体库，不建额外数据表，不插短代码，文章里就是普通图片直链。前台访客页面加载0字节，哪天不想用了直接停用或删除，博客照常访问，不会受任何影响。
- **重活全放浏览器**：图片缩放、WebP/AVIF转码压缩、自动水印、Canvas裁剪调色全都在你自己的浏览器里算完再上传。服务端PHP只管校验转发和返直链，几乎不占服务器性能，低配机器批量传图也不会卡死。

## 功能

- 连接OpenList后直接图形化点选存储目录、行内新建文件夹，不用手敲路径；初始化向导里就能直接设好压缩参数和单文件大小上限
- 自动识别文章、页面、说说等自定义文章类型，按类型和分类自动分目录，中文分类名和标题自动转拼音，外链全英文
- 默认生成不含`?sign=`的永久直链，私有挂载可按需开启签名，也支持填自定义CDN域名
- 浏览器本地转码压缩（WebP/AVIF/JPEG/PNG），GIF动图和SVG自动跳过，不破坏动图
- 6种自动水印（文字、图片Logo、图文、斜向平铺文字、平铺图片、底部相框），支持`{site}`、`{date}`、`{year}`、`{author}`变量，后台右侧实时预览
- 后台图库带目录树和30秒目录缓存，支持拖拽和`Ctrl+V`粘贴上传、批量移动/复制/重命名/删除、灯箱看图，一键复制直链、Markdown或HTML
- 内置Canvas图片编辑器，可直接裁剪、旋转、翻转、调色，改完覆盖原图或另存
- 适配古腾堡（图片、图集、封面、媒体和文本区块）、文章侧栏和经典编辑器；WordPress左侧栏统一单入口，鼠标悬停可直达「图库」「自动水印」「图床设置」

## 安装

环境要求：WordPress 6.2+、PHP 7.4+（建议开启OpenSSL扩展）、已开启API的OpenList。

1. 从[Releases](https://github.com/YuXia-Net/openlist-photo-bed/releases)下载`openlist-photo-bed-1.0.zip`。
2. 在WordPress后台进入「插件 → 安装插件 → 上传插件」，上传并启用。
3. 点击左侧栏「OpenList图床」，按4步引导填好服务地址、Token（或账号密码）、存储目录、分类规则和压缩/水印参数即可。

> 上传大图遇到体积超限时，可以到「OpenList图床 → 图床设置 → 图片压缩与上传限制」调大上限，同时注意PHP本身的`upload_max_filesize`和`post_max_size`。

## 安全细节

- OpenList Token和密码入库前用`AES-256-GCM`加密，密钥从当前站点的`wp_salt('auth')`派生，每次保存随机生成IV；设置页不明文回显凭据
- 服务端不信前端传的MIME，直接查文件头魔数验证真实图片格式，宽高超过`16384px`直接拒绝（防解压炸弹）；SVG默认关闭，手动放行后服务端也会清理`<script>`、`on*`事件、`foreignObject`和`javascript:`
- 保存OpenList地址与CDN域名时拦截非HTTP(S)协议及链路本地、云元数据等地址，防SSRF
- 所有文件浏览、新建、改名、移动、复制、删除请求都会规范化路径并锁定在管理员选定的`base_path`内，拦截`..`跨目录访问
- 普通上传要求`upload_files`权限，删除、移动与改名要求`delete_posts`权限，读写与危险操作走独立Nonce校验
- 卸载插件时`uninstall.php`会自动删掉数据库里的配置项和缓存

## 目录结构

```text
openlist-photo-bed/
├── openlist-photo-bed.php      # 主入口、AJAX接口与上传校验
├── uninstall.php               # 卸载清理
├── includes/
│   ├── class-opb-api.php       # OpenList API封装
│   ├── class-opb-settings.php  # 菜单、设置页与加密读写
│   └── class-opb-pinyin.php    # 中文转拼音与路径清洗
├── assets/
│   ├── img/logo.svg            # 插件图标
│   ├── js/watermark.js         # 压缩、水印渲染与Toast提示
│   ├── js/admin.js             # 向导、设置与水印预览
│   ├── js/gallery.js           # 图库与文件管理
│   ├── js/image-editor.js      # Canvas图片编辑
│   ├── js/editor.js            # 古腾堡与经典编辑器接入
│   └── css/editor.css          # 后台样式
├── LICENSE
└── README.md
```

## License

[MIT](LICENSE) © 夏
