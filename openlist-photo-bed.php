<?php
/**
 * Plugin Name: OpenList Photo Bed
 * Description: 对接OpenList的WordPress轻量图床插件。支持图库管理、自动压缩、文字/图片水印与直链复制。
 * Version: 1.0
 * Requires at least: 6.2
 * Requires PHP: 7.4
 * Author: 夏
 * License: MIT
 * License URI: https://opensource.org/licenses/MIT
 * Text Domain: openlist-photo-bed
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

if ( ! defined( 'OPB_VERSION' ) ) {
	define( 'OPB_VERSION', '1.0' );
}
define( 'OPB_FILE', __FILE__ );
define( 'OPB_DIR', plugin_dir_path( __FILE__ ) );
define( 'OPB_URL', plugin_dir_url( __FILE__ ) );

require_once OPB_DIR . 'includes/class-opb-pinyin.php';
require_once OPB_DIR . 'includes/class-opb-settings.php';
require_once OPB_DIR . 'includes/class-opb-api.php';

final class OpenList_Photo_Bed {
	private static $instance = null;

	public static function instance() {
		if ( null === self::$instance ) {
			self::$instance = new self();
		}
		return self::$instance;
	}

	private function __construct() {
		OPB_Settings::init();
		add_filter( 'plugin_action_links_' . plugin_basename( OPB_FILE ), array( $this, 'plugin_links' ) );
		add_filter( 'plugin_row_meta', array( $this, 'plugin_row_meta' ), 10, 2 );
		add_action( 'media_buttons', array( $this, 'render_classic_button' ), 15 );
		add_action( 'admin_enqueue_scripts', array( $this, 'enqueue_admin_assets' ) );
		add_action( 'enqueue_block_editor_assets', array( $this, 'enqueue_block_assets' ) );
		add_action( 'wp_ajax_opb_upload', array( $this, 'ajax_upload' ) );
		add_action( 'wp_ajax_opb_list', array( $this, 'ajax_list' ) );
		add_action( 'wp_ajax_opb_delete', array( $this, 'ajax_delete' ) );
		add_action( 'wp_ajax_opb_batch_delete', array( $this, 'ajax_batch_delete' ) );
		add_action( 'wp_ajax_opb_rename', array( $this, 'ajax_rename' ) );
		add_action( 'wp_ajax_opb_move', array( $this, 'ajax_move' ) );
		add_action( 'wp_ajax_opb_copy', array( $this, 'ajax_copy' ) );
		add_action( 'wp_ajax_opb_gallery_mkdir', array( $this, 'ajax_gallery_mkdir' ) );
		add_action( 'wp_ajax_opb_read_image', array( $this, 'ajax_read_image' ) );
		add_action( 'wp_ajax_opb_test', array( $this, 'ajax_test' ) );
		add_action( 'wp_ajax_opb_browse_dirs', array( $this, 'ajax_browse_dirs' ) );
		add_action( 'wp_ajax_opb_mkdir', array( $this, 'ajax_mkdir' ) );
		add_action( 'wp_ajax_opb_init_save', array( $this, 'ajax_init_save' ) );
		add_action( 'wp_ajax_opb_save_watermark', array( $this, 'ajax_save_watermark' ) );
	}

	public function plugin_links( $links ) {
		$app_url = admin_url( 'admin.php?page=openlist-photo-bed' );
		$settings_url = admin_url( 'admin.php?page=openlist-photo-bed-settings' );
		array_unshift( $links, '<a href="' . esc_url( $app_url ) . '">图库</a>', '<a href="' . esc_url( $settings_url ) . '">设置</a>' );
		return $links;
	}

	public function plugin_row_meta( $links, $file ) {
		if ( plugin_basename( OPB_FILE ) !== $file ) {
			return $links;
		}
		$links[] = '<a href="https://github.com/YuXia-Net/openlist-photo-bed" target="_blank" rel="noopener noreferrer">访问GitHub源代码</a>';
		return $links;
	}

	public function render_classic_button( $editor_id ) {
		if ( ! current_user_can( 'upload_files' ) ) {
			return;
		}
		echo '<button type="button" class="button opb-open-trigger" data-editor="' . esc_attr( $editor_id ) . '"><span class="dashicons dashicons-cloud-upload" style="vertical-align:text-bottom;margin-right:3px;"></span>上传到OpenList</button>';
	}

	private function editor_config() {
		$opts = OPB_Settings::get();
		$post_id = isset( $_GET['post'] ) ? absint( $_GET['post'] ) : 0;
		$post_type = isset( $_GET['post_type'] ) ? sanitize_key( wp_unslash( (string) $_GET['post_type'] ) ) : '';
		if ( $post_id && function_exists( 'get_post_type' ) ) {
			$post_type = (string) get_post_type( $post_id ) ?: $post_type;
		}
		if ( '' === $post_type ) {
			$post_type = 'post';
		}
		$post_title = $post_id ? get_the_title( $post_id ) : '';
		$taxonomy = OPB_Settings::primary_taxonomy_for_type( $post_type );
		$tax_rest_base = 'category' === $taxonomy ? 'categories' : $taxonomy;
		if ( '' !== $taxonomy && function_exists( 'get_taxonomy' ) ) {
			$tax_obj = get_taxonomy( $taxonomy );
			if ( $tax_obj && ! empty( $tax_obj->rest_base ) ) {
				$tax_rest_base = (string) $tax_obj->rest_base;
			}
		}
		$cat_name = '';
		$cat_map = array();
		if ( '' !== $taxonomy ) {
			if ( $post_id && function_exists( 'get_the_terms' ) ) {
				$terms = get_the_terms( $post_id, $taxonomy );
				if ( is_array( $terms ) && ! empty( $terms[0]->name ) ) {
					$cat_name = (string) $terms[0]->name;
				}
			}
			if ( function_exists( 'get_terms' ) ) {
				$all_terms = get_terms( array( 'taxonomy' => $taxonomy, 'hide_empty' => false ) );
				if ( is_array( $all_terms ) ) {
					foreach ( $all_terms as $t ) {
						if ( isset( $t->term_id, $t->name ) ) {
							$cat_map[ (int) $t->term_id ] = (string) $t->name;
						}
					}
				}
			}
		}
		$user = function_exists( 'wp_get_current_user' ) ? wp_get_current_user() : null;
		return array(
			'ajaxUrl'         => admin_url( 'admin-ajax.php' ),
			'nonce'           => wp_create_nonce( 'opb_editor_nonce' ),
			'settingsUrl'     => admin_url( 'admin.php?page=openlist-photo-bed-settings' ),
			'galleryUrl'      => admin_url( 'admin.php?page=openlist-photo-bed' ),
			'configured'      => ! empty( $opts['initialized'] ) && '' !== trim( (string) $opts['api_url'] ) && '' !== trim( (string) $opts['base_path'] ),
			'canDelete'       => current_user_can( 'delete_posts' ),
			'canManage'       => current_user_can( 'manage_options' ),
			'siteName'        => (string) get_bloginfo( 'name' ),
			'authorName'      => $user && ! empty( $user->display_name ) ? (string) $user->display_name : '',
			'postId'          => $post_id,
			'postType'        => $post_type,
			'postTitle'       => $post_title,
			'taxonomy'        => $taxonomy,
			'taxonomyRest'    => $tax_rest_base,
			'categoryName'    => $cat_name,
			'categories'      => $cat_map,
			'basePath'        => $opts['base_path'] ?: '/blog-images',
			'splitPostType'   => ! empty( $opts['split_post_type'] ),
			'typeDir'         => OPB_Settings::resolve_type_segment( $opts, $post_type ),
			'pathRule'        => (string) ( $opts['path_rule'] ?? 'post_category' ),
			'compressEnabled' => (bool) $opts['compress_enabled'],
			'outputFormat'    => $opts['output_format'],
			'quality'         => (int) $opts['quality'],
			'maxWidth'        => (int) $opts['max_width'],
			'maxSizeMb'       => (float) $opts['max_size_mb'],
			'preserveGifSvg'  => (bool) $opts['preserve_gif_svg'],
			'allowedExts'     => array_values( array_filter( array_map( 'trim', explode( ',', strtolower( $opts['allowed_exts'] ) ) ) ) ),
			'lazyLoad'        => (bool) $opts['lazy_load'],
			'includeSign'     => ! empty( $opts['include_sign'] ),
			'copyFormat'      => (string) ( $opts['copy_format'] ?? 'url' ),
			'watermark'       => OPB_Settings::watermark_config( $opts ),
		);
	}

	private function asset_ver( $rel ) {
		$full = OPB_DIR . ltrim( $rel, '/' );
		return OPB_VERSION . ( is_file( $full ) ? '.' . filemtime( $full ) : '' );
	}

	public function enqueue_admin_assets( $hook ) {
		$app_hooks = array(
			'toplevel_page_openlist-photo-bed',
			'openlisttu-chuang_page_openlist-photo-bed-watermark',
			'openlisttu-chuang_page_openlist-photo-bed-settings',
		);
		$page_param = isset( $_GET['page'] ) ? sanitize_key( wp_unslash( (string) $_GET['page'] ) ) : '';
		$is_opb_page = in_array( $hook, $app_hooks, true ) || in_array( $page_param, array( 'openlist-photo-bed', 'openlist-photo-bed-watermark', 'openlist-photo-bed-settings' ), true );
		if ( $is_opb_page && current_user_can( 'upload_files' ) ) {
			if ( current_user_can( 'manage_options' ) && function_exists( 'wp_enqueue_media' ) ) {
				wp_enqueue_media();
			}
			wp_enqueue_style( 'opb-editor', OPB_URL . 'assets/css/editor.css', array(), $this->asset_ver( 'assets/css/editor.css' ) );
			wp_enqueue_script( 'opb-watermark', OPB_URL . 'assets/js/watermark.js', array(), $this->asset_ver( 'assets/js/watermark.js' ), true );
			wp_enqueue_script( 'opb-image-editor', OPB_URL . 'assets/js/image-editor.js', array( 'opb-watermark' ), $this->asset_ver( 'assets/js/image-editor.js' ), true );
			wp_enqueue_script( 'opb-gallery', OPB_URL . 'assets/js/gallery.js', array( 'opb-watermark', 'opb-image-editor' ), $this->asset_ver( 'assets/js/gallery.js' ), true );
			wp_localize_script( 'opb-gallery', 'OPBed', $this->editor_config() );
			if ( current_user_can( 'manage_options' ) ) {
				wp_enqueue_script( 'opb-admin', OPB_URL . 'assets/js/admin.js', array( 'opb-watermark' ), $this->asset_ver( 'assets/js/admin.js' ), true );
				wp_localize_script( 'opb-admin', 'OPBAdmin', array(
					'ajaxUrl'    => admin_url( 'admin-ajax.php' ),
					'nonce'      => wp_create_nonce( 'opb_admin_nonce' ),
					'siteName'   => (string) get_bloginfo( 'name' ),
					'authorName' => (string) ( wp_get_current_user()->display_name ?? '' ),
					'watermark'  => OPB_Settings::watermark_config( OPB_Settings::get() ),
				) );
			}
			return;
		}
		if ( ! in_array( $hook, array( 'post.php', 'post-new.php' ), true ) || ! current_user_can( 'upload_files' ) ) {
			return;
		}
		if ( function_exists( 'get_current_screen' ) ) {
			$screen = get_current_screen();
			if ( $screen && method_exists( $screen, 'is_block_editor' ) && $screen->is_block_editor() ) {
				return;
			}
		}
		wp_enqueue_style( 'opb-editor', OPB_URL . 'assets/css/editor.css', array(), $this->asset_ver( 'assets/css/editor.css' ) );
		wp_enqueue_script( 'opb-watermark', OPB_URL . 'assets/js/watermark.js', array(), $this->asset_ver( 'assets/js/watermark.js' ), true );
		wp_enqueue_script( 'opb-image-editor', OPB_URL . 'assets/js/image-editor.js', array( 'opb-watermark' ), $this->asset_ver( 'assets/js/image-editor.js' ), true );
		wp_enqueue_script( 'opb-editor', OPB_URL . 'assets/js/editor.js', array( 'opb-watermark', 'opb-image-editor' ), $this->asset_ver( 'assets/js/editor.js' ), true );
		wp_localize_script( 'opb-editor', 'OPBed', $this->editor_config() );
	}

	public function enqueue_block_assets() {
		if ( ! current_user_can( 'upload_files' ) ) {
			return;
		}
		wp_enqueue_style( 'opb-editor', OPB_URL . 'assets/css/editor.css', array(), $this->asset_ver( 'assets/css/editor.css' ) );
		wp_enqueue_script( 'opb-watermark', OPB_URL . 'assets/js/watermark.js', array(), $this->asset_ver( 'assets/js/watermark.js' ), true );
		wp_enqueue_script( 'opb-image-editor', OPB_URL . 'assets/js/image-editor.js', array( 'opb-watermark' ), $this->asset_ver( 'assets/js/image-editor.js' ), true );
		if ( wp_script_is( 'opb-editor', 'registered' ) ) {
			wp_deregister_script( 'opb-editor' );
		}
		wp_enqueue_script(
			'opb-editor',
			OPB_URL . 'assets/js/editor.js',
			array( 'opb-watermark', 'opb-image-editor', 'wp-hooks', 'wp-element', 'wp-components', 'wp-block-editor', 'wp-compose', 'wp-data', 'wp-blocks', 'wp-plugins', 'wp-editor' ),
			$this->asset_ver( 'assets/js/editor.js' ),
			true
		);
		wp_localize_script( 'opb-editor', 'OPBed', $this->editor_config() );
	}

	private function require_post_method() {
		if ( 'POST' !== strtoupper( (string) ( $_SERVER['REQUEST_METHOD'] ?? '' ) ) ) {
			wp_send_json_error( array( 'message' => '仅支持POST请求。' ), 405 );
		}
	}

	private function build_admin_test_opts() {
		$opts = OPB_Settings::get();
		foreach ( array( 'api_url', 'auth_mode', 'api_token', 'username', 'password', 'base_path' ) as $k ) {
			if ( isset( $_POST[ $k ] ) && is_scalar( $_POST[ $k ] ) ) {
				$val = trim( (string) wp_unslash( $_POST[ $k ] ) );
				if ( '' !== $val || ( 'password' !== $k && 'api_token' !== $k ) ) {
					$opts[ $k ] = $val;
				}
			}
		}
		return $opts;
	}

	public static function sanitize_svg_binary( $svg ) {
		if ( false === stripos( $svg, '<svg' ) ) {
			return new WP_Error( 'opb_bad_svg', '无效的SVG文件。' );
		}
		$clean = preg_replace( '#<(script|foreignObject|iframe|object|embed|applet|meta|link)\b[^>]*>.*?</\1>#is', '', $svg );
		$clean = preg_replace( '#<(script|foreignObject|iframe|object|embed|applet|meta|link)\b[^>]*/?>#is', '', (string) $clean );
		$clean = preg_replace( '/\son[a-z]+\s*=\s*("[^"]*"|\'[^\']*\'|[^\s>]+)/i', '', (string) $clean );
		$clean = preg_replace( '/(href|xlink:href|src)\s*=\s*["\']?\s*(javascript|vbscript|data\s*:\s*text\/html)[^"\'>\s]*["\']?/i', '', (string) $clean );
		if ( false === stripos( (string) $clean, '<svg' ) ) {
			return new WP_Error( 'opb_bad_svg', 'SVG文件未通过安全校验。' );
		}
		return (string) $clean;
	}

	public static function verify_raster_magic( $binary, $ext ) {
		$len = strlen( $binary );
		if ( $len < 12 ) {
			return false;
		}
		$head = substr( $binary, 0, 16 );
		$ok = false;
		if ( ( 'jpg' === $ext || 'jpeg' === $ext ) && 0 === strncmp( $head, "\xFF\xD8\xFF", 3 ) ) {
			$ok = true;
		} elseif ( 'png' === $ext && 0 === strncmp( $head, "\x89PNG\r\n\x1A\n", 8 ) ) {
			$ok = true;
		} elseif ( 'gif' === $ext && ( 0 === strncmp( $head, 'GIF87a', 6 ) || 0 === strncmp( $head, 'GIF89a', 6 ) ) ) {
			$ok = true;
		} elseif ( 'webp' === $ext && 0 === strncmp( $head, 'RIFF', 4 ) && 0 === strncmp( substr( $head, 8, 4 ), 'WEBP', 4 ) ) {
			$ok = true;
		} elseif ( 'avif' === $ext && 0 === strncmp( substr( $head, 4, 4 ), 'ftyp', 4 ) && ( false !== strpos( substr( $head, 8, 8 ), 'avif' ) || false !== strpos( substr( $head, 8, 8 ), 'avis' ) || false !== strpos( substr( $head, 8, 8 ), 'mif1' ) ) ) {
			$ok = true;
		} elseif ( function_exists( 'finfo_open' ) ) {
			$finfo = finfo_open( FILEINFO_MIME_TYPE );
			$detected = $finfo ? (string) finfo_buffer( $finfo, $binary ) : '';
			if ( $finfo ) {
				finfo_close( $finfo );
			}
			$ok = in_array( $detected, array( 'image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/avif' ), true );
		}
		if ( ! $ok ) {
			return false;
		}
		$dims = @getimagesizefromstring( $binary );
		if ( is_array( $dims ) && ( $dims[0] > 16384 || $dims[1] > 16384 ) ) {
			return false;
		}
		return true;
	}

	public function ajax_upload() {
		$this->require_post_method();
		check_ajax_referer( 'opb_editor_nonce', 'nonce' );
		if ( ! current_user_can( 'upload_files' ) ) {
			wp_send_json_error( array( 'message' => '当前账号无上传权限。' ), 403 );
		}
		if ( empty( $_FILES['file'] ) || ! is_array( $_FILES['file'] ) ) {
			wp_send_json_error( array( 'message' => '未收到上传文件，请重新选择图片。若文件较大，请检查服务器PHP的post_max_size限制。' ), 400 );
		}
		$upload_err = (int) ( $_FILES['file']['error'] ?? UPLOAD_ERR_NO_FILE );
		if ( UPLOAD_ERR_OK !== $upload_err ) {
			if ( UPLOAD_ERR_INI_SIZE === $upload_err || UPLOAD_ERR_FORM_SIZE === $upload_err ) {
				wp_send_json_error( array( 'message' => '文件体积超过服务器PHP上传限制（upload_max_filesize=' . ini_get( 'upload_max_filesize' ) . '），请开启本地压缩或在服务器PHP配置中调大上限。' ), 400 );
			}
			if ( UPLOAD_ERR_PARTIAL === $upload_err ) {
				wp_send_json_error( array( 'message' => '文件上传中断，请检查网络后重试。' ), 400 );
			}
			if ( UPLOAD_ERR_NO_TMP_DIR === $upload_err || UPLOAD_ERR_CANT_WRITE === $upload_err ) {
				wp_send_json_error( array( 'message' => '服务器临时目录不可写，请检查PHP临时目录权限。' ), 500 );
			}
			wp_send_json_error( array( 'message' => '未收到有效的图片文件（错误码：' . $upload_err . '）。' ), 400 );
		}

		$opts = OPB_Settings::get();
		if ( empty( $opts['initialized'] ) || '' === trim( (string) $opts['api_url'] ) || '' === trim( (string) $opts['base_path'] ) ) {
			wp_send_json_error( array( 'message' => '尚未完成初始化配置，请前往「OpenList图床 → 图床设置」完成连接。' ), 400 );
		}

		$file = $_FILES['file'];
		$size = (int) ( $file['size'] ?? 0 );
		$max_bytes = (int) round( max( 0.5, (float) $opts['max_size_mb'] ) * 1048576 );
		if ( $size <= 0 ) {
			wp_send_json_error( array( 'message' => '文件内容为空，无法上传。' ), 400 );
		}
		if ( $size > $max_bytes ) {
			$actual_mb = number_format( $size / 1048576, 2 );
			wp_send_json_error( array( 'message' => '文件大小（' . $actual_mb . 'MB）超过限制（当前上限' . $opts['max_size_mb'] . 'MB），请前往「OpenList图床 → 图床设置 → 图片压缩与上传限制」调大单文件上限。' ), 400 );
		}

		$orig_name = sanitize_file_name( wp_unslash( (string) ( $file['name'] ?? 'image.webp' ) ) );
		$ext = strtolower( pathinfo( $orig_name, PATHINFO_EXTENSION ) );
		$allowed = array_filter( array_map( 'trim', explode( ',', strtolower( (string) $opts['allowed_exts'] ) ) ) );
		if ( 'jpeg' === $ext && in_array( 'jpg', $allowed, true ) ) {
			$allowed[] = 'jpeg';
		}
		if ( ! $ext || ! in_array( $ext, $allowed, true ) ) {
			wp_send_json_error( array( 'message' => '不支持的文件格式：.' . esc_html( $ext ) . '。如需允许该格式，请前往「OpenList图床 → 图床设置 → 允许的格式」中添加。' ), 400 );
		}

		$tmp = (string) ( $file['tmp_name'] ?? '' );
		if ( ! $tmp || ! is_uploaded_file( $tmp ) ) {
			wp_send_json_error( array( 'message' => '上传文件校验失败。' ), 400 );
		}

		$binary = file_get_contents( $tmp );
		if ( false === $binary || '' === $binary ) {
			wp_send_json_error( array( 'message' => '读取上传文件失败。' ), 500 );
		}

		if ( 'svg' === $ext ) {
			$sanitized = self::sanitize_svg_binary( $binary );
			if ( is_wp_error( $sanitized ) ) {
				wp_send_json_error( array( 'message' => $sanitized->get_error_message() ), 400 );
			}
			$binary = $sanitized;
			$size = strlen( $binary );
		} elseif ( ! self::verify_raster_magic( $binary, $ext ) ) {
			wp_send_json_error( array( 'message' => '图片内容校验未通过（可能文件已损坏、扩展名与实际格式不符，或分辨率超过16384px）。' ), 400 );
		}

		$post_id = isset( $_POST['post_id'] ) ? absint( $_POST['post_id'] ) : 0;
		$post_type = isset( $_POST['post_type'] ) ? sanitize_key( wp_unslash( (string) $_POST['post_type'] ) ) : '';
		if ( '' === $post_type && $post_id && function_exists( 'get_post_type' ) ) {
			$post_type = (string) get_post_type( $post_id );
		}
		$post_title = isset( $_POST['post_title'] ) ? sanitize_text_field( wp_unslash( (string) $_POST['post_title'] ) ) : '';
		if ( '' === $post_title && $post_id ) {
			$post_title = (string) get_the_title( $post_id );
		}
		$post_type = $post_type ?: 'post';
		$category = isset( $_POST['category'] ) ? sanitize_text_field( wp_unslash( (string) $_POST['category'] ) ) : '';
		$taxonomy = OPB_Settings::primary_taxonomy_for_type( $post_type );
		if ( '' === $category && $post_id && '' !== $taxonomy && function_exists( 'get_the_terms' ) ) {
			$terms = get_the_terms( $post_id, $taxonomy );
			if ( is_array( $terms ) && ! empty( $terms[0]->name ) ) {
				$category = (string) $terms[0]->name;
			}
		}

		$req_target_dir = isset( $_POST['target_dir'] ) ? trim( sanitize_text_field( wp_unslash( (string) $_POST['target_dir'] ) ) ) : '';
		if ( '' !== $req_target_dir ) {
			$target_dir = OPB_API::sanitize_remote_path( $req_target_dir );
		} else {
			$target_dir = OPB_Settings::resolve_directory( $opts, array(
				'post_id'      => $post_id,
				'post_type'    => $post_type,
				'post_title'   => $post_title,
				'category'     => $category,
				'has_taxonomy' => '' !== $taxonomy,
			) );
		}
		if ( ! OPB_API::is_within_base( $target_dir, $opts['base_path'] ) ) {
			wp_send_json_error( array( 'message' => '目标路径超出存储目录范围。' ), 403 );
		}

		$overwrite_name = isset( $_POST['overwrite_name'] ) ? sanitize_file_name( wp_unslash( (string) $_POST['overwrite_name'] ) ) : '';
		if ( '' !== $overwrite_name ) {
			if ( ! current_user_can( 'delete_posts' ) ) {
				wp_send_json_error( array( 'message' => '当前账号无覆盖原文件权限。' ), 403 );
			}
			$ow_stem = OPB_Pinyin::slugify( pathinfo( $overwrite_name, PATHINFO_FILENAME ), 64, 'edited' );
			$filename = $ow_stem . '.' . $ext;
		} else {
			$filename = OPB_Settings::resolve_filename( $opts, $orig_name, $ext, $binary );
		}
		$remote_path = rtrim( $target_dir, '/' ) . '/' . $filename;

		$api = new OPB_API( $opts );
		$result = $api->upload_image( $remote_path, $binary );
		if ( is_wp_error( $result ) ) {
			wp_send_json_error( array( 'message' => $result->get_error_message() ), 502 );
		}

		$alt = isset( $_POST['alt'] ) ? sanitize_text_field( wp_unslash( (string) $_POST['alt'] ) ) : '';
		if ( '' === $alt ) {
			$alt = pathinfo( $orig_name, PATHINFO_FILENAME );
		}

		wp_send_json_success( array(
			'url'      => $result['url'],
			'raw_url'  => $result['raw_url'],
			'path'     => $remote_path,
			'filename' => $filename,
			'size'     => $size,
			'alt'      => $alt,
		) );
	}

	public function ajax_list() {
		$this->require_post_method();
		check_ajax_referer( 'opb_editor_nonce', 'nonce' );
		if ( ! current_user_can( 'upload_files' ) ) {
			wp_send_json_error( array( 'message' => '当前账号无访问权限。' ), 403 );
		}
		$opts = OPB_Settings::get();
		$base = OPB_API::sanitize_remote_path( (string) ( $opts['base_path'] ?: '/' ) );
		$req_dir = isset( $_POST['path'] ) ? sanitize_text_field( wp_unslash( (string) $_POST['path'] ) ) : $base;
		$dir = OPB_API::sanitize_remote_path( $req_dir ?: $base );
		if ( ! OPB_API::is_within_base( $dir, $base ) ) {
			$dir = $base;
		}
		$page = max( 1, isset( $_POST['page'] ) ? absint( $_POST['page'] ) : 1 );
		$dirs_only = ! empty( $_POST['dirs_only'] );
		$refresh = ! empty( $_POST['refresh'] );

		$api = new OPB_API( $opts );
		$res = $api->list_dir( $dir, $page, 100, $dirs_only, $refresh );
		if ( is_wp_error( $res ) ) {
			wp_send_json_error( array( 'message' => $res->get_error_message() ), 502 );
		}
		wp_send_json_success( $res );
	}

	private function parse_names_post() {
		$raw = isset( $_POST['names'] ) ? wp_unslash( $_POST['names'] ) : array();
		if ( is_string( $raw ) ) {
			$decoded = json_decode( $raw, true );
			$raw = is_array( $decoded ) ? $decoded : array_filter( array_map( 'trim', explode( ',', $raw ) ) );
		}
		if ( ! is_array( $raw ) ) {
			return array();
		}
		$out = array();
		foreach ( $raw as $item ) {
			if ( ! is_scalar( $item ) ) {
				continue;
			}
			$name = trim( (string) $item );
			if ( '' !== $name && '.' !== $name && '..' !== $name && false === strpos( $name, '/' ) && false === strpos( $name, '\\' ) && false === strpos( $name, "\0" ) ) {
				$out[] = $name;
			}
		}
		return array_values( array_unique( $out ) );
	}

	public function ajax_delete() {
		$this->require_post_method();
		check_ajax_referer( 'opb_editor_nonce', 'nonce' );
		if ( ! current_user_can( 'delete_posts' ) ) {
			wp_send_json_error( array( 'message' => '当前账号无删除权限。' ), 403 );
		}
		$opts = OPB_Settings::get();
		$base = OPB_API::sanitize_remote_path( (string) ( $opts['base_path'] ?: '' ) );
		if ( '' === $base || '/' === $base ) {
			wp_send_json_error( array( 'message' => '未配置受限存储目录，无法执行删除操作。' ), 403 );
		}
		$dir = isset( $_POST['dir'] ) ? OPB_API::sanitize_remote_path( sanitize_text_field( wp_unslash( (string) $_POST['dir'] ) ) ) : '';
		$name = isset( $_POST['name'] ) ? trim( (string) wp_unslash( $_POST['name'] ) ) : '';
		$is_dir = ! empty( $_POST['is_dir'] );
		if ( '' === $name || false !== strpos( $name, '/' ) || false !== strpos( $name, '\\' ) || '..' === $name || '' === $dir || ! OPB_API::is_within_base( $dir, $base ) ) {
			wp_send_json_error( array( 'message' => '仅允许删除存储目录内的项目。' ), 403 );
		}
		if ( ! $is_dir ) {
			$ext = strtolower( pathinfo( $name, PATHINFO_EXTENSION ) );
			if ( ! in_array( $ext, array( 'jpg', 'jpeg', 'png', 'webp', 'avif', 'gif', 'svg' ), true ) ) {
				wp_send_json_error( array( 'message' => '仅允许删除图片文件或子目录。' ), 400 );
			}
		}

		$api = new OPB_API( $opts );
		$res = $api->remove_file( $dir, $name );
		if ( is_wp_error( $res ) ) {
			wp_send_json_error( array( 'message' => $res->get_error_message() ), 502 );
		}
		wp_send_json_success( array( 'deleted' => true ) );
	}

	public function ajax_batch_delete() {
		$this->require_post_method();
		check_ajax_referer( 'opb_editor_nonce', 'nonce' );
		if ( ! current_user_can( 'delete_posts' ) ) {
			wp_send_json_error( array( 'message' => '当前账号无删除权限。' ), 403 );
		}
		$opts = OPB_Settings::get();
		$base = OPB_API::sanitize_remote_path( (string) ( $opts['base_path'] ?: '' ) );
		$dir = isset( $_POST['dir'] ) ? OPB_API::sanitize_remote_path( sanitize_text_field( wp_unslash( (string) $_POST['dir'] ) ) ) : '';
		$names = $this->parse_names_post();
		if ( '' === $base || '/' === $base || '' === $dir || ! OPB_API::is_within_base( $dir, $base ) || empty( $names ) ) {
			wp_send_json_error( array( 'message' => '无效的批量删除参数。' ), 400 );
		}
		$api = new OPB_API( $opts );
		$res = $api->remove_items( $dir, $names );
		if ( is_wp_error( $res ) ) {
			wp_send_json_error( array( 'message' => $res->get_error_message() ), 502 );
		}
		wp_send_json_success( array( 'deleted' => count( $names ) ) );
	}

	public function ajax_rename() {
		$this->require_post_method();
		check_ajax_referer( 'opb_editor_nonce', 'nonce' );
		if ( ! current_user_can( 'delete_posts' ) ) {
			wp_send_json_error( array( 'message' => '当前账号无重命名权限。' ), 403 );
		}
		$opts = OPB_Settings::get();
		$base = OPB_API::sanitize_remote_path( (string) ( $opts['base_path'] ?: '' ) );
		$path = isset( $_POST['path'] ) ? OPB_API::sanitize_remote_path( sanitize_text_field( wp_unslash( (string) $_POST['path'] ) ) ) : '';
		$is_dir = ! empty( $_POST['is_dir'] );
		$raw_name = isset( $_POST['new_name'] ) ? sanitize_text_field( wp_unslash( (string) $_POST['new_name'] ) ) : '';
		if ( '' === $base || '/' === $base || '' === $path || $path === $base || ! OPB_API::is_within_base( $path, $base ) ) {
			wp_send_json_error( array( 'message' => '仅允许重命名存储目录内的项目。' ), 403 );
		}
		if ( $is_dir ) {
			$new_name = OPB_Pinyin::slugify( $raw_name, 48, '' );
		} else {
			$orig_ext = strtolower( pathinfo( $path, PATHINFO_EXTENSION ) );
			$stem = OPB_Pinyin::slugify( pathinfo( $raw_name, PATHINFO_FILENAME ) ?: $raw_name, 64, '' );
			$new_name = '' !== $stem && '' !== $orig_ext ? $stem . '.' . $orig_ext : '';
		}
		if ( '' === $new_name ) {
			wp_send_json_error( array( 'message' => '请输入有效的新名称。' ), 400 );
		}
		$api = new OPB_API( $opts );
		$res = $api->rename_item( $path, $new_name );
		if ( is_wp_error( $res ) ) {
			wp_send_json_error( array( 'message' => $res->get_error_message() ), 502 );
		}
		wp_send_json_success( $res );
	}

	public function ajax_move() {
		$this->require_post_method();
		check_ajax_referer( 'opb_editor_nonce', 'nonce' );
		if ( ! current_user_can( 'delete_posts' ) ) {
			wp_send_json_error( array( 'message' => '当前账号无移动文件权限。' ), 403 );
		}
		$opts = OPB_Settings::get();
		$base = OPB_API::sanitize_remote_path( (string) ( $opts['base_path'] ?: '' ) );
		$src = isset( $_POST['src_dir'] ) ? OPB_API::sanitize_remote_path( sanitize_text_field( wp_unslash( (string) $_POST['src_dir'] ) ) ) : '';
		$dst = isset( $_POST['dst_dir'] ) ? OPB_API::sanitize_remote_path( sanitize_text_field( wp_unslash( (string) $_POST['dst_dir'] ) ) ) : '';
		$names = $this->parse_names_post();
		if ( '' === $base || '/' === $base || ! OPB_API::is_within_base( $src, $base ) || ! OPB_API::is_within_base( $dst, $base ) || empty( $names ) ) {
			wp_send_json_error( array( 'message' => '源目录或目标目录超出存储范围。' ), 403 );
		}
		foreach ( $names as $n ) {
			$item_path = rtrim( $src, '/' ) . '/' . $n;
			if ( $dst === $item_path || 0 === strpos( $dst, $item_path . '/' ) ) {
				wp_send_json_error( array( 'message' => '不能将文件夹移动到其自身或子目录中。' ), 400 );
			}
		}
		$api = new OPB_API( $opts );
		$res = $api->move_items( $src, $dst, $names );
		if ( is_wp_error( $res ) ) {
			wp_send_json_error( array( 'message' => $res->get_error_message() ), 502 );
		}
		wp_send_json_success( array( 'moved' => count( $names ), 'dst_dir' => $dst ) );
	}

	public function ajax_copy() {
		$this->require_post_method();
		check_ajax_referer( 'opb_editor_nonce', 'nonce' );
		if ( ! current_user_can( 'upload_files' ) ) {
			wp_send_json_error( array( 'message' => '当前账号无复制文件权限。' ), 403 );
		}
		$opts = OPB_Settings::get();
		$base = OPB_API::sanitize_remote_path( (string) ( $opts['base_path'] ?: '' ) );
		$src = isset( $_POST['src_dir'] ) ? OPB_API::sanitize_remote_path( sanitize_text_field( wp_unslash( (string) $_POST['src_dir'] ) ) ) : '';
		$dst = isset( $_POST['dst_dir'] ) ? OPB_API::sanitize_remote_path( sanitize_text_field( wp_unslash( (string) $_POST['dst_dir'] ) ) ) : '';
		$names = $this->parse_names_post();
		if ( '' === $base || '/' === $base || ! OPB_API::is_within_base( $src, $base ) || ! OPB_API::is_within_base( $dst, $base ) || empty( $names ) ) {
			wp_send_json_error( array( 'message' => '源目录或目标目录超出存储范围。' ), 403 );
		}
		$api = new OPB_API( $opts );
		$res = $api->copy_items( $src, $dst, $names );
		if ( is_wp_error( $res ) ) {
			wp_send_json_error( array( 'message' => $res->get_error_message() ), 502 );
		}
		wp_send_json_success( array( 'copied' => count( $names ), 'dst_dir' => $dst ) );
	}

	public function ajax_gallery_mkdir() {
		$this->require_post_method();
		check_ajax_referer( 'opb_editor_nonce', 'nonce' );
		if ( ! current_user_can( 'upload_files' ) ) {
			wp_send_json_error( array( 'message' => '当前账号无新建文件夹权限。' ), 403 );
		}
		$opts = OPB_Settings::get();
		$base = OPB_API::sanitize_remote_path( (string) ( $opts['base_path'] ?: '' ) );
		$parent = isset( $_POST['parent'] ) ? OPB_API::sanitize_remote_path( sanitize_text_field( wp_unslash( (string) $_POST['parent'] ) ) ) : $base;
		if ( '' === $base || '/' === $base || ! OPB_API::is_within_base( $parent, $base ) ) {
			wp_send_json_error( array( 'message' => '仅允许在存储目录内新建文件夹。' ), 403 );
		}
		$raw_name = isset( $_POST['name'] ) ? sanitize_text_field( wp_unslash( (string) $_POST['name'] ) ) : '';
		$slug = OPB_Pinyin::slugify( $raw_name, 48, '' );
		if ( '' === $slug ) {
			wp_send_json_error( array( 'message' => '请输入有效的文件夹名称。' ), 400 );
		}
		$target = rtrim( $parent, '/' ) . '/' . $slug;
		$api = new OPB_API( $opts );
		$res = $api->make_dir( $target );
		if ( is_wp_error( $res ) ) {
			wp_send_json_error( array( 'message' => $res->get_error_message() ), 502 );
		}
		wp_send_json_success( array( 'path' => $target, 'name' => $slug ) );
	}

	public function ajax_read_image() {
		check_ajax_referer( 'opb_editor_nonce', 'nonce' );
		if ( ! current_user_can( 'upload_files' ) ) {
			status_header( 403 );
			exit;
		}
		$opts = OPB_Settings::get();
		$base = OPB_API::sanitize_remote_path( (string) ( $opts['base_path'] ?: '' ) );
		$raw_path = isset( $_REQUEST['path'] ) ? sanitize_text_field( wp_unslash( (string) $_REQUEST['path'] ) ) : '';
		$path = OPB_API::sanitize_remote_path( $raw_path );
		if ( '' === $base || '/' === $base || '' === $path || ! OPB_API::is_within_base( $path, $base ) ) {
			status_header( 403 );
			exit;
		}
		$ext = strtolower( pathinfo( $path, PATHINFO_EXTENSION ) );
		$mime_map = array(
			'jpg'  => 'image/jpeg',
			'jpeg' => 'image/jpeg',
			'png'  => 'image/png',
			'webp' => 'image/webp',
			'avif' => 'image/avif',
			'gif'  => 'image/gif',
		);
		if ( ! isset( $mime_map[ $ext ] ) ) {
			status_header( 400 );
			exit;
		}
		$api = new OPB_API( $opts );
		$res = $api->fetch_file_binary( $path );
		if ( is_wp_error( $res ) || ! self::verify_raster_magic( $res['binary'], $ext ) ) {
			status_header( 502 );
			exit;
		}
		nocache_headers();
		header( 'Content-Type: ' . $mime_map[ $ext ] );
		header( 'X-Content-Type-Options: nosniff' );
		header( 'Content-Length: ' . strlen( $res['binary'] ) );
		echo $res['binary'];
		exit;
	}

	public function ajax_test() {
		$this->require_post_method();
		check_ajax_referer( 'opb_admin_nonce', 'nonce' );
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_send_json_error( array( 'message' => '仅管理员可执行连接测试。' ), 403 );
		}
		$api = new OPB_API( $this->build_admin_test_opts() );
		$res = $api->test_connection();
		if ( is_wp_error( $res ) ) {
			wp_send_json_error( array( 'message' => $res->get_error_message() ), 502 );
		}
		wp_send_json_success( $res );
	}

	public function ajax_browse_dirs() {
		$this->require_post_method();
		check_ajax_referer( 'opb_admin_nonce', 'nonce' );
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_send_json_error( array( 'message' => '仅管理员可浏览存储目录。' ), 403 );
		}
		$path = isset( $_POST['path'] ) ? OPB_API::sanitize_remote_path( sanitize_text_field( wp_unslash( (string) $_POST['path'] ) ) ) : '/';
		$api = new OPB_API( $this->build_admin_test_opts() );
		$res = $api->list_dir( $path, 1, 100, true );
		if ( is_wp_error( $res ) ) {
			wp_send_json_error( array( 'message' => $res->get_error_message() ), 502 );
		}
		wp_send_json_success( $res );
	}

	public function ajax_mkdir() {
		$this->require_post_method();
		check_ajax_referer( 'opb_admin_nonce', 'nonce' );
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_send_json_error( array( 'message' => '仅管理员可新建目录。' ), 403 );
		}
		$parent = isset( $_POST['parent'] ) ? OPB_API::sanitize_remote_path( sanitize_text_field( wp_unslash( (string) $_POST['parent'] ) ) ) : '/';
		$raw_name = isset( $_POST['name'] ) ? sanitize_text_field( wp_unslash( (string) $_POST['name'] ) ) : '';
		$slug = OPB_Pinyin::slugify( $raw_name, 48, '' );
		if ( '' === $slug ) {
			wp_send_json_error( array( 'message' => '请输入有效的文件夹名称。' ), 400 );
		}
		$target = rtrim( $parent, '/' ) . '/' . $slug;
		$api = new OPB_API( $this->build_admin_test_opts() );
		$res = $api->make_dir( $target );
		if ( is_wp_error( $res ) ) {
			wp_send_json_error( array( 'message' => $res->get_error_message() ), 502 );
		}
		wp_send_json_success( array( 'path' => $target, 'name' => $slug ) );
	}

	public function ajax_init_save() {
		$this->require_post_method();
		check_ajax_referer( 'opb_admin_nonce', 'nonce' );
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_send_json_error( array( 'message' => '仅管理员可保存初始化配置。' ), 403 );
		}
		$prev = OPB_Settings::get();
		$raw = array_merge( $prev, array(
			'initialized'      => 1,
			'api_url'          => isset( $_POST['api_url'] ) ? wp_unslash( (string) $_POST['api_url'] ) : $prev['api_url'],
			'auth_mode'        => isset( $_POST['auth_mode'] ) ? wp_unslash( (string) $_POST['auth_mode'] ) : $prev['auth_mode'],
			'api_token'        => isset( $_POST['api_token'] ) ? wp_unslash( (string) $_POST['api_token'] ) : '',
			'username'         => isset( $_POST['username'] ) ? wp_unslash( (string) $_POST['username'] ) : $prev['username'],
			'password'         => isset( $_POST['password'] ) ? wp_unslash( (string) $_POST['password'] ) : '',
			'base_path'        => isset( $_POST['base_path'] ) ? wp_unslash( (string) $_POST['base_path'] ) : '',
			'split_post_type'  => isset( $_POST['split_post_type'] ) ? ( empty( $_POST['split_post_type'] ) ? 0 : 1 ) : $prev['split_post_type'],
			'path_rule'        => isset( $_POST['path_rule'] ) ? wp_unslash( (string) $_POST['path_rule'] ) : $prev['path_rule'],
			'name_rule'        => isset( $_POST['name_rule'] ) ? wp_unslash( (string) $_POST['name_rule'] ) : $prev['name_rule'],
			'output_format'    => isset( $_POST['output_format'] ) ? wp_unslash( (string) $_POST['output_format'] ) : $prev['output_format'],
			'url_mode'         => isset( $_POST['url_mode'] ) ? wp_unslash( (string) $_POST['url_mode'] ) : $prev['url_mode'],
			'include_sign'     => isset( $_POST['include_sign'] ) ? ( empty( $_POST['include_sign'] ) ? 0 : 1 ) : (int) ( $prev['include_sign'] ?? 0 ),
			'compress_enabled' => isset( $_POST['compress_enabled'] ) ? ( empty( $_POST['compress_enabled'] ) ? 0 : 1 ) : $prev['compress_enabled'],
			'quality'          => isset( $_POST['quality'] ) ? absint( $_POST['quality'] ) : $prev['quality'],
			'max_width'        => isset( $_POST['max_width'] ) ? absint( $_POST['max_width'] ) : $prev['max_width'],
			'max_size_mb'      => isset( $_POST['max_size_mb'] ) ? absint( $_POST['max_size_mb'] ) : $prev['max_size_mb'],
			'wm_enabled'       => isset( $_POST['wm_enabled'] ) ? ( empty( $_POST['wm_enabled'] ) ? 0 : 1 ) : (int) ( $prev['wm_enabled'] ?? 0 ),
			'wm_type'          => isset( $_POST['wm_type'] ) ? wp_unslash( (string) $_POST['wm_type'] ) : (string) ( $prev['wm_type'] ?? 'text' ),
			'wm_text'          => isset( $_POST['wm_text'] ) ? wp_unslash( (string) $_POST['wm_text'] ) : (string) ( $prev['wm_text'] ?? '© {site}' ),
			'wm_opacity'       => isset( $_POST['wm_opacity'] ) ? absint( $_POST['wm_opacity'] ) : (int) ( $prev['wm_opacity'] ?? 55 ),
			'wm_position'      => isset( $_POST['wm_position'] ) ? wp_unslash( (string) $_POST['wm_position'] ) : (string) ( $prev['wm_position'] ?? 'br' ),
			'auto_mkdir'       => 1,
		) );

		$clean_url = OPB_API::validate_endpoint_url( $raw['api_url'] );
		if ( is_wp_error( $clean_url ) ) {
			wp_send_json_error( array( 'message' => $clean_url->get_error_message() ), 400 );
		}
		$clean_path = OPB_Pinyin::normalize_path( (string) $raw['base_path'] );
		if ( '' === $clean_path || '/' === $clean_path ) {
			wp_send_json_error( array( 'message' => '请选择具体的挂载目录，不支持直接保存到根目录。' ), 400 );
		}
		$discovered = OPB_Settings::discover_post_types( is_array( $prev['type_dirs'] ?? null ) ? $prev['type_dirs'] : array() );
		$default_map = array();
		foreach ( $discovered as $t ) {
			$default_map[ $t['slug'] ] = $t['dir'];
		}
		$raw['type_dirs'] = OPB_Settings::sanitize_type_dirs( $default_map );
		$raw['base_path'] = $clean_path;

		update_option( OPB_Settings::OPTION_KEY, $raw );
		OPB_Settings::flush();
		wp_send_json_success( array(
			'message'   => '配置已保存。',
			'base_path' => $clean_path,
		) );
	}

	public function ajax_save_watermark() {
		$this->require_post_method();
		check_ajax_referer( 'opb_admin_nonce', 'nonce' );
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_send_json_error( array( 'message' => '仅管理员可修改水印配置。' ), 403 );
		}
		$prev = OPB_Settings::get();
		$raw = $prev;
		foreach ( OPB_Settings::watermark_keys() as $k ) {
			if ( isset( $_POST[ $k ] ) && is_scalar( $_POST[ $k ] ) ) {
				$raw[ $k ] = wp_unslash( (string) $_POST[ $k ] );
			}
		}
		update_option( OPB_Settings::OPTION_KEY, $raw );
		OPB_Settings::flush();
		$saved = OPB_Settings::get();
		wp_send_json_success( array(
			'message'   => '水印配置已保存。',
			'watermark' => OPB_Settings::watermark_config( $saved ),
		) );
	}
}

OpenList_Photo_Bed::instance();
