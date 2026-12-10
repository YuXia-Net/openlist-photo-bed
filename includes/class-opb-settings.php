<?php
if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class OPB_Settings {
	const OPTION_KEY = 'opb_options';
	private static $cache = null;

	private static $excluded_post_types = array(
		'attachment',
		'revision',
		'nav_menu_item',
		'custom_css',
		'customize_changeset',
		'oembed_cache',
		'user_request',
		'wp_block',
		'wp_template',
		'wp_template_part',
		'wp_global_styles',
		'wp_navigation',
		'wp_font_family',
		'wp_font_face',
		'wp_pattern',
	);

	private static $note_like_types = array(
		'dtg_note',
		'shuoshuo',
		'moment',
		'moments',
		'note',
		'notes',
		'talk',
		'talks',
		'memo',
		'status',
	);

	public static function init() {
		add_action( 'admin_menu', array( __CLASS__, 'register_menu' ) );
		add_action( 'admin_init', array( __CLASS__, 'register_setting' ) );
		add_action( 'update_option_' . self::OPTION_KEY, array( __CLASS__, 'flush' ) );
		add_action( 'add_option_' . self::OPTION_KEY, array( __CLASS__, 'flush' ) );
	}

	public static function flush() {
		self::$cache = null;
	}

	private static function crypto_key() {
		$salt = function_exists( 'wp_salt' ) ? wp_salt( 'auth' ) : ( defined( 'AUTH_KEY' ) ? AUTH_KEY : 'opb-local-fallback-key' );
		return hash( 'sha256', $salt . '|openlist-photo-bed-v1-gcm', true );
	}

	public static function encrypt_secret( $plain ) {
		$plain = (string) $plain;
		if ( '' === $plain || 0 === strpos( $plain, 'gcm:' ) ) {
			return $plain;
		}
		if ( ! function_exists( 'openssl_encrypt' ) ) {
			return $plain;
		}
		$iv = random_bytes( 12 );
		$tag = '';
		$cipher = openssl_encrypt( $plain, 'aes-256-gcm', self::crypto_key(), OPENSSL_RAW_DATA, $iv, $tag, '', 16 );
		if ( false === $cipher || 16 !== strlen( $tag ) ) {
			return $plain;
		}
		return 'gcm:' . base64_encode( $iv . $tag . $cipher );
	}

	public static function decrypt_secret( $stored ) {
		$stored = (string) $stored;
		if ( '' === $stored ) {
			return '';
		}
		if ( 0 !== strpos( $stored, 'gcm:' ) ) {
			return $stored;
		}
		if ( ! function_exists( 'openssl_decrypt' ) ) {
			return '';
		}
		$raw = base64_decode( substr( $stored, 4 ), true );
		if ( false === $raw || strlen( $raw ) < 29 ) {
			return '';
		}
		$iv = substr( $raw, 0, 12 );
		$tag = substr( $raw, 12, 16 );
		$cipher = substr( $raw, 28 );
		$plain = openssl_decrypt( $cipher, 'aes-256-gcm', self::crypto_key(), OPENSSL_RAW_DATA, $iv, $tag );
		return false === $plain ? '' : $plain;
	}

	public static function default_dir_for_post_type( $post_type ) {
		$pt = strtolower( trim( (string) $post_type ) );
		if ( '' === $pt || 'post' === $pt ) {
			return 'posts';
		}
		if ( 'page' === $pt ) {
			return 'pages';
		}
		if ( in_array( $pt, self::$note_like_types, true ) ) {
			return 'notes';
		}
		return OPB_Pinyin::slugify( $pt, 24, 'posts' );
	}

	public static function primary_taxonomy_for_type( $post_type ) {
		$pt = strtolower( trim( (string) $post_type ) ) ?: 'post';
		if ( 'post' === $pt ) {
			return 'category';
		}
		if ( function_exists( 'get_object_taxonomies' ) ) {
			$tax_objs = get_object_taxonomies( $pt, 'objects' );
			if ( is_array( $tax_objs ) ) {
				foreach ( $tax_objs as $tax ) {
					if ( empty( $tax->name ) || 'post_format' === $tax->name ) {
						continue;
					}
					if ( ! empty( $tax->hierarchical ) && ( ! isset( $tax->show_ui ) || $tax->show_ui ) ) {
						return (string) $tax->name;
					}
				}
			}
		}
		return '';
	}

	public static function discover_post_types( array $saved_type_dirs = array() ) {
		$items = array();
		if ( function_exists( 'get_post_types' ) ) {
			$objs = get_post_types( array( 'show_ui' => true ), 'objects' );
			if ( is_array( $objs ) ) {
				$ordered = array();
				foreach ( array( 'post', 'page' ) as $priority ) {
					if ( isset( $objs[ $priority ] ) ) {
						$ordered[ $priority ] = $objs[ $priority ];
					}
				}
				foreach ( $objs as $slug => $obj ) {
					if ( isset( $ordered[ $slug ] ) || in_array( $slug, self::$excluded_post_types, true ) ) {
						continue;
					}
					$ordered[ $slug ] = $obj;
				}
				foreach ( $ordered as $slug => $obj ) {
					$label = ! empty( $obj->labels->singular_name )
						? (string) $obj->labels->singular_name
						: ( ! empty( $obj->label ) ? (string) $obj->label : $slug );
					if ( 'post' === $slug ) {
						$label = '文章';
					} elseif ( 'page' === $slug ) {
						$label = '页面';
					}
					$tax = self::primary_taxonomy_for_type( $slug );
					$dir = isset( $saved_type_dirs[ $slug ] ) && '' !== $saved_type_dirs[ $slug ]
						? OPB_Pinyin::slugify( (string) $saved_type_dirs[ $slug ], 24, self::default_dir_for_post_type( $slug ) )
						: self::default_dir_for_post_type( $slug );
					$items[ $slug ] = array(
						'slug'         => $slug,
						'label'        => $label,
						'dir'          => $dir,
						'has_taxonomy' => '' !== $tax,
						'taxonomy'     => $tax,
						'detected'     => true,
					);
				}
			}
		}

		if ( empty( $items ) ) {
			$fallback = array(
				'post'     => array( 'label' => '文章', 'has_taxonomy' => true, 'taxonomy' => 'category' ),
				'dtg_note' => array( 'label' => '说说', 'has_taxonomy' => false, 'taxonomy' => '' ),
				'page'     => array( 'label' => '页面', 'has_taxonomy' => false, 'taxonomy' => '' ),
			);
			foreach ( $fallback as $slug => $meta ) {
				$dir = isset( $saved_type_dirs[ $slug ] ) && '' !== $saved_type_dirs[ $slug ]
					? OPB_Pinyin::slugify( (string) $saved_type_dirs[ $slug ], 24, self::default_dir_for_post_type( $slug ) )
					: self::default_dir_for_post_type( $slug );
				$items[ $slug ] = array(
					'slug'         => $slug,
					'label'        => $meta['label'],
					'dir'          => $dir,
					'has_taxonomy' => $meta['has_taxonomy'],
					'taxonomy'     => $meta['taxonomy'],
					'detected'     => true,
				);
			}
		}

		foreach ( $saved_type_dirs as $slug => $dir ) {
			$clean_slug = preg_replace( '/[^a-z0-9_-]/', '', strtolower( (string) $slug ) );
			if ( '' === $clean_slug || isset( $items[ $clean_slug ] ) || in_array( $clean_slug, self::$excluded_post_types, true ) ) {
				continue;
			}
			$items[ $clean_slug ] = array(
				'slug'         => $clean_slug,
				'label'        => $clean_slug,
				'dir'          => OPB_Pinyin::slugify( (string) $dir, 24, self::default_dir_for_post_type( $clean_slug ) ),
				'has_taxonomy' => false,
				'taxonomy'     => '',
				'detected'     => false,
			);
		}

		return array_values( $items );
	}

	public static function defaults() {
		return array(
			'initialized'      => 0,
			'api_url'          => '',
			'auth_mode'        => 'token',
			'api_token'        => '',
			'username'         => '',
			'password'         => '',
			'base_path'        => '',
			'auto_mkdir'       => 1,
			'split_post_type'  => 1,
			'type_dirs'        => array(
				'post' => 'posts',
				'page' => 'pages',
			),
			'url_mode'         => 'direct',
			'include_sign'     => 0,
			'copy_format'      => 'url',
			'cdn_domain'       => '',
			'strip_prefix'     => '',
			'path_rule'        => 'post_category',
			'custom_template'  => '{type}/{category}/{post_pinyin}',
			'name_rule'        => 'timestamp_rand',
			'compress_enabled' => 1,
			'output_format'    => 'webp',
			'quality'          => 82,
			'max_width'        => 1920,
			'max_size_mb'      => 10,
			'preserve_gif_svg' => 1,
			'allowed_exts'     => 'jpg,jpeg,png,webp,avif,gif',
			'lazy_load'        => 1,
			'wm_enabled'       => 0,
			'wm_type'          => 'text',
			'wm_text'          => '© {site}',
			'wm_subtext'       => '{date}',
			'wm_image_url'     => '',
			'wm_position'      => 'br',
			'wm_opacity'       => 55,
			'wm_scale'         => 18,
			'wm_font_size'     => 28,
			'wm_color'         => '#ffffff',
			'wm_stroke_color'  => '#0f172a',
			'wm_shadow'        => 1,
			'wm_bg_pill'       => 0,
			'wm_frame_theme'   => 'light',
			'wm_angle'         => -28,
			'wm_tile_gap'      => 180,
			'wm_margin'        => 3,
			'wm_min_width'     => 320,
		);
	}

	public static function watermark_keys() {
		return array(
			'wm_enabled',
			'wm_type',
			'wm_text',
			'wm_subtext',
			'wm_image_url',
			'wm_position',
			'wm_opacity',
			'wm_scale',
			'wm_font_size',
			'wm_color',
			'wm_stroke_color',
			'wm_shadow',
			'wm_bg_pill',
			'wm_frame_theme',
			'wm_angle',
			'wm_tile_gap',
			'wm_margin',
			'wm_min_width',
		);
	}

	public static function watermark_config( array $o ) {
		return array(
			'enabled'     => ! empty( $o['wm_enabled'] ),
			'type'        => (string) ( $o['wm_type'] ?? 'text' ),
			'text'        => (string) ( $o['wm_text'] ?? '© {site}' ),
			'subtext'     => (string) ( $o['wm_subtext'] ?? '{date}' ),
			'imageUrl'    => (string) ( $o['wm_image_url'] ?? '' ),
			'position'    => (string) ( $o['wm_position'] ?? 'br' ),
			'opacity'     => (int) ( $o['wm_opacity'] ?? 55 ),
			'scale'       => (int) ( $o['wm_scale'] ?? 18 ),
			'fontSize'    => (int) ( $o['wm_font_size'] ?? 28 ),
			'color'       => (string) ( $o['wm_color'] ?? '#ffffff' ),
			'strokeColor' => (string) ( $o['wm_stroke_color'] ?? '#0f172a' ),
			'shadow'      => ! empty( $o['wm_shadow'] ),
			'bgPill'      => ! empty( $o['wm_bg_pill'] ),
			'frameTheme'  => (string) ( $o['wm_frame_theme'] ?? 'light' ),
			'angle'       => (int) ( $o['wm_angle'] ?? -28 ),
			'tileGap'     => (int) ( $o['wm_tile_gap'] ?? 180 ),
			'margin'      => (int) ( $o['wm_margin'] ?? 3 ),
			'minWidth'    => (int) ( $o['wm_min_width'] ?? 320 ),
		);
	}

	public static function get() {
		if ( null !== self::$cache ) {
			return self::$cache;
		}
		$saved = get_option( self::OPTION_KEY, array() );
		$opts = wp_parse_args( is_array( $saved ) ? $saved : array(), self::defaults() );
		if ( ! is_array( $opts['type_dirs'] ) ) {
			$opts['type_dirs'] = self::defaults()['type_dirs'];
		}
		$opts['api_token'] = self::decrypt_secret( $opts['api_token'] );
		$opts['password'] = self::decrypt_secret( $opts['password'] );
		self::$cache = $opts;
		return self::$cache;
	}

	public static function resolve_type_segment( array $opts, $post_type ) {
		$pt = preg_replace( '/[^a-z0-9_-]/', '', strtolower( trim( (string) $post_type ) ) ) ?: 'post';
		$map = isset( $opts['type_dirs'] ) && is_array( $opts['type_dirs'] ) ? $opts['type_dirs'] : array();
		if ( isset( $map[ $pt ] ) && '' !== trim( (string) $map[ $pt ] ) ) {
			return OPB_Pinyin::slugify( (string) $map[ $pt ], 24, self::default_dir_for_post_type( $pt ) );
		}
		return self::default_dir_for_post_type( $pt );
	}

	public static function resolve_directory( array $opts, array $ctx = array() ) {
		$raw_base = trim( (string) ( $opts['base_path'] ?? '' ) );
		$base = '' !== $raw_base ? OPB_Pinyin::normalize_path( $raw_base ) : '/blog-images';

		$post_id = absint( $ctx['post_id'] ?? 0 );
		$post_type = preg_replace( '/[^a-z0-9_-]/', '', strtolower( trim( (string) ( $ctx['post_type'] ?? 'post' ) ) ) ) ?: 'post';
		$post_title = (string) ( $ctx['post_title'] ?? '' );
		$category = trim( (string) ( $ctx['category'] ?? '' ) );

		$type_seg = self::resolve_type_segment( $opts, $post_type );
		$split = ! empty( $opts['split_post_type'] );
		$has_cat = '' !== $category;

		if ( array_key_exists( 'has_taxonomy', $ctx ) ) {
			$has_tax = (bool) $ctx['has_taxonomy'];
		} elseif ( function_exists( 'get_object_taxonomies' ) && function_exists( 'post_type_exists' ) && post_type_exists( $post_type ) ) {
			$has_tax = '' !== self::primary_taxonomy_for_type( $post_type );
		} else {
			$has_tax = 'post' === $post_type || $has_cat;
		}

		$year = gmdate( 'Y' );
		$month = gmdate( 'm' );
		$day = gmdate( 'd' );
		$pinyin_slug = OPB_Pinyin::slugify( $post_title, 48, $post_id ? 'post-' . $post_id : 'draft' );
		$cat_slug = $has_cat
			? OPB_Pinyin::slugify( $category, 36, 'uncategorized' )
			: ( $has_tax ? 'uncategorized' : $type_seg );
		$user = function_exists( 'wp_get_current_user' ) ? wp_get_current_user() : null;
		$user_slug = $user && ! empty( $user->user_login ) ? OPB_Pinyin::slugify( $user->user_login, 24, 'user' ) : 'author';

		$rule = (string) ( $opts['path_rule'] ?? 'post_category' );
		$prefix = ( $split && 'custom' !== $rule ) ? $type_seg : '';

		switch ( $rule ) {
			case 'post_category':
				if ( $has_cat ) {
					$sub = $cat_slug;
				} elseif ( ! $has_tax ) {
					$sub = $split ? '' : $type_seg;
				} else {
					$sub = 'uncategorized';
				}
				break;
			case 'category_post':
				if ( $has_cat ) {
					$sub = $cat_slug . '/' . $pinyin_slug;
				} elseif ( ! $has_tax ) {
					$sub = $split ? $pinyin_slug : $type_seg . '/' . $pinyin_slug;
				} else {
					$sub = 'uncategorized/' . $pinyin_slug;
				}
				break;
			case 'post_slug':
				$sub = $pinyin_slug;
				break;
			case 'post_id':
				$sub = $post_id ? 'post-' . $post_id : 'drafts';
				break;
			case 'date_ym':
				$sub = $year . '/' . $month;
				break;
			case 'date_ymd':
				$sub = $year . '/' . $month . '/' . $day;
				break;
			case 'flat':
				$sub = '';
				break;
			case 'custom':
				$tpl = (string) ( $opts['custom_template'] ?? '{type}/{category}/{post_pinyin}' );
				$sub = strtr( $tpl, array(
					'{type}'        => $type_seg,
					'{category}'    => $cat_slug,
					'{year}'        => $year,
					'{month}'       => $month,
					'{day}'         => $day,
					'{post_id}'     => $post_id ? (string) $post_id : '0',
					'{post_slug}'   => $pinyin_slug,
					'{post_pinyin}' => $pinyin_slug,
					'{user}'        => $user_slug,
				) );
				break;
			default:
				$sub = $has_tax ? $cat_slug : ( $split ? '' : $type_seg );
		}

		$parts = array_filter( array( rtrim( $base, '/' ), $prefix, ltrim( $sub, '/' ) ), static function ( $v ) {
			return '' !== $v;
		} );
		return OPB_Pinyin::normalize_path( implode( '/', $parts ) );
	}

	public static function resolve_filename( array $opts, $orig_name, $ext, $binary = '' ) {
		$ext = preg_replace( '/[^a-z0-9]/', '', strtolower( (string) $ext ) ) ?: 'webp';
		$rule = (string) ( $opts['name_rule'] ?? 'timestamp_rand' );
		$rand = substr( bin2hex( random_bytes( 4 ) ), 0, 6 );

		switch ( $rule ) {
			case 'pinyin_short':
				$stem = OPB_Pinyin::slugify( pathinfo( $orig_name, PATHINFO_FILENAME ), 36, 'img' );
				return $stem . '-' . substr( $rand, 0, 4 ) . '.' . $ext;
			case 'uuid':
				return substr( bin2hex( random_bytes( 6 ) ), 0, 12 ) . '.' . $ext;
			case 'md5_short':
				$hash = '' !== $binary ? substr( md5( $binary ), 0, 12 ) : substr( md5( $orig_name . $rand ), 0, 12 );
				return $hash . '.' . $ext;
			case 'timestamp_rand':
			default:
				return gmdate( 'Ymd-His' ) . '-' . $rand . '.' . $ext;
		}
	}

	public static function sanitize_type_dirs( $raw_map ) {
		$clean = array();
		if ( is_array( $raw_map ) ) {
			foreach ( $raw_map as $slug => $dir ) {
				$k = preg_replace( '/[^a-z0-9_-]/', '', strtolower( trim( (string) $slug ) ) );
				if ( '' === $k || in_array( $k, self::$excluded_post_types, true ) ) {
					continue;
				}
				$v = OPB_Pinyin::slugify( (string) $dir, 24, self::default_dir_for_post_type( $k ) );
				$clean[ $k ] = $v;
			}
		}
		if ( empty( $clean['post'] ) ) {
			$clean['post'] = 'posts';
		}
		if ( empty( $clean['page'] ) ) {
			$clean['page'] = 'pages';
		}
		return $clean;
	}

	public static function sanitize( $input ) {
		$input = is_array( $input ) ? $input : array();
		$prev = self::get();
		$d = self::defaults();
		$out = array();

		$raw_url = untrailingslashit( esc_url_raw( trim( (string) ( $input['api_url'] ?? '' ) ), array( 'http', 'https' ) ) );
		if ( '' !== $raw_url && class_exists( 'OPB_API' ) ) {
			$checked = OPB_API::validate_endpoint_url( $raw_url );
			$out['api_url'] = is_wp_error( $checked ) ? (string) $prev['api_url'] : $checked;
		} else {
			$out['api_url'] = $raw_url;
		}
		$out['auth_mode'] = in_array( $input['auth_mode'] ?? '', array( 'token', 'password' ), true ) ? $input['auth_mode'] : $d['auth_mode'];

		if ( ! empty( $input['clear_api_token'] ) ) {
			$out['api_token'] = '';
		} else {
			$tok = trim( (string) ( $input['api_token'] ?? '' ) );
			$plain_tok = '' !== $tok ? sanitize_text_field( $tok ) : (string) $prev['api_token'];
			$out['api_token'] = self::encrypt_secret( $plain_tok );
		}
		$out['username'] = sanitize_text_field( trim( (string) ( $input['username'] ?? '' ) ) );
		if ( ! empty( $input['clear_password'] ) ) {
			$out['password'] = '';
		} else {
			$pw = (string) ( $input['password'] ?? '' );
			$plain_pw = '' !== $pw ? $pw : (string) $prev['password'];
			$out['password'] = self::encrypt_secret( $plain_pw );
		}

		$raw_bp = trim( (string) ( $input['base_path'] ?? '' ) );
		$out['base_path'] = '' !== $raw_bp ? OPB_Pinyin::normalize_path( $raw_bp ) : ( '' !== (string) $prev['base_path'] ? OPB_Pinyin::normalize_path( (string) $prev['base_path'] ) : '' );
		$out['initialized'] = ( ! empty( $input['initialized'] ) && '' !== $out['api_url'] && '' !== $out['base_path'] ) ? 1 : 0;

		$out['auto_mkdir'] = empty( $input['auto_mkdir'] ) ? 0 : 1;
		$out['split_post_type'] = empty( $input['split_post_type'] ) ? 0 : 1;
		$out['type_dirs'] = self::sanitize_type_dirs( $input['type_dirs'] ?? ( $prev['type_dirs'] ?? $d['type_dirs'] ) );

		$out['url_mode'] = in_array( $input['url_mode'] ?? '', array( 'direct', 'raw_url', 'cdn' ), true ) ? $input['url_mode'] : $d['url_mode'];
		$out['include_sign'] = array_key_exists( 'include_sign', $input ) ? ( empty( $input['include_sign'] ) ? 0 : 1 ) : (int) ( $prev['include_sign'] ?? 0 );
		$out['copy_format'] = in_array( $input['copy_format'] ?? '', array( 'url', 'markdown', 'html' ), true ) ? $input['copy_format'] : ( (string) ( $prev['copy_format'] ?? $d['copy_format'] ) );
		$raw_cdn = untrailingslashit( esc_url_raw( trim( (string) ( $input['cdn_domain'] ?? '' ) ), array( 'http', 'https' ) ) );
		if ( '' !== $raw_cdn && class_exists( 'OPB_API' ) ) {
			$checked_cdn = OPB_API::validate_endpoint_url( $raw_cdn );
			$out['cdn_domain'] = is_wp_error( $checked_cdn ) ? '' : $checked_cdn;
		} else {
			$out['cdn_domain'] = $raw_cdn;
		}
		$out['strip_prefix'] = '' !== trim( (string) ( $input['strip_prefix'] ?? '' ) ) ? OPB_Pinyin::normalize_path( (string) $input['strip_prefix'] ) : '';

		$valid_rules = array( 'post_category', 'category_post', 'post_slug', 'post_id', 'date_ym', 'date_ymd', 'flat', 'custom' );
		$out['path_rule'] = in_array( $input['path_rule'] ?? '', $valid_rules, true ) ? $input['path_rule'] : $d['path_rule'];
		$out['custom_template'] = sanitize_text_field( trim( (string) ( $input['custom_template'] ?? $d['custom_template'] ) ) ) ?: $d['custom_template'];
		$out['name_rule'] = in_array( $input['name_rule'] ?? '', array( 'timestamp_rand', 'pinyin_short', 'uuid', 'md5_short' ), true ) ? $input['name_rule'] : $d['name_rule'];

		$out['compress_enabled'] = empty( $input['compress_enabled'] ) ? 0 : 1;
		$out['output_format'] = in_array( $input['output_format'] ?? '', array( 'webp', 'avif', 'jpeg', 'png', 'original' ), true ) ? $input['output_format'] : $d['output_format'];
		$out['quality'] = max( 10, min( 100, absint( $input['quality'] ?? $d['quality'] ) ) );
		$out['max_width'] = max( 0, min( 8192, absint( $input['max_width'] ?? $d['max_width'] ) ) );
		$out['max_size_mb'] = max( 1, min( 100, (int) round( (float) ( $input['max_size_mb'] ?? $d['max_size_mb'] ) ) ) );
		$out['preserve_gif_svg'] = empty( $input['preserve_gif_svg'] ) ? 0 : 1;

		$safe_whitelist = array( 'jpg', 'jpeg', 'png', 'webp', 'avif', 'gif', 'svg' );
		$exts = array_filter( array_map( static function ( $e ) use ( $safe_whitelist ) {
			$clean = preg_replace( '/[^a-z0-9]/', '', strtolower( trim( $e ) ) );
			return in_array( $clean, $safe_whitelist, true ) ? $clean : '';
		}, explode( ',', (string) ( $input['allowed_exts'] ?? $d['allowed_exts'] ) ) ) );
		$out['allowed_exts'] = $exts ? implode( ',', array_unique( $exts ) ) : $d['allowed_exts'];
		$out['lazy_load'] = empty( $input['lazy_load'] ) ? 0 : 1;

		$wm_src = array_key_exists( 'wm_type', $input ) || array_key_exists( 'wm_enabled', $input ) ? $input : $prev;
		$valid_wm_types = array( 'text', 'image', 'combo', 'tile_text', 'tile_image', 'frame' );
		$valid_wm_pos = array( 'tl', 'tc', 'tr', 'ml', 'mc', 'mr', 'bl', 'bc', 'br' );
		$out['wm_enabled'] = empty( $wm_src['wm_enabled'] ) ? 0 : 1;
		$out['wm_type'] = in_array( $wm_src['wm_type'] ?? '', $valid_wm_types, true ) ? $wm_src['wm_type'] : $d['wm_type'];
		$out['wm_text'] = sanitize_text_field( (string) ( $wm_src['wm_text'] ?? $d['wm_text'] ) );
		$out['wm_subtext'] = sanitize_text_field( (string) ( $wm_src['wm_subtext'] ?? $d['wm_subtext'] ) );
		$out['wm_image_url'] = esc_url_raw( trim( (string) ( $wm_src['wm_image_url'] ?? '' ) ), array( 'http', 'https' ) );
		$out['wm_position'] = in_array( $wm_src['wm_position'] ?? '', $valid_wm_pos, true ) ? $wm_src['wm_position'] : $d['wm_position'];
		$out['wm_opacity'] = max( 5, min( 100, absint( $wm_src['wm_opacity'] ?? $d['wm_opacity'] ) ) );
		$out['wm_scale'] = max( 5, min( 60, absint( $wm_src['wm_scale'] ?? $d['wm_scale'] ) ) );
		$out['wm_font_size'] = max( 12, min( 80, absint( $wm_src['wm_font_size'] ?? $d['wm_font_size'] ) ) );
		$out['wm_color'] = sanitize_hex_color( (string) ( $wm_src['wm_color'] ?? $d['wm_color'] ) ) ?: $d['wm_color'];
		$out['wm_stroke_color'] = sanitize_hex_color( (string) ( $wm_src['wm_stroke_color'] ?? $d['wm_stroke_color'] ) ) ?: $d['wm_stroke_color'];
		$out['wm_shadow'] = empty( $wm_src['wm_shadow'] ) ? 0 : 1;
		$out['wm_bg_pill'] = empty( $wm_src['wm_bg_pill'] ) ? 0 : 1;
		$out['wm_frame_theme'] = in_array( $wm_src['wm_frame_theme'] ?? '', array( 'light', 'dark' ), true ) ? $wm_src['wm_frame_theme'] : $d['wm_frame_theme'];
		$out['wm_angle'] = max( -60, min( 60, (int) ( $wm_src['wm_angle'] ?? $d['wm_angle'] ) ) );
		$out['wm_tile_gap'] = max( 80, min( 400, absint( $wm_src['wm_tile_gap'] ?? $d['wm_tile_gap'] ) ) );
		$out['wm_margin'] = max( 1, min( 15, absint( $wm_src['wm_margin'] ?? $d['wm_margin'] ) ) );
		$out['wm_min_width'] = max( 0, min( 2000, absint( $wm_src['wm_min_width'] ?? $d['wm_min_width'] ) ) );

		if ( function_exists( 'delete_transient' ) ) {
			delete_transient( 'opb_jwt_' . hash( 'sha256', $out['api_url'] . '|' . $out['username'] ) );
			delete_transient( 'opb_jwt_' . hash( 'sha256', (string) $prev['api_url'] . '|' . (string) $prev['username'] ) );
		}
		return $out;
	}

	public static function register_setting() {
		register_setting( 'opb_group', self::OPTION_KEY, array( 'sanitize_callback' => array( __CLASS__, 'sanitize' ), 'default' => self::defaults() ) );
	}

	public static function menu_icon_uri() {
		$svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="black"><ellipse cx="5.2" cy="9.8" rx="2.1" ry="2.6" transform="rotate(-18 5.2 9.8)"/><ellipse cx="9.6" cy="6.6" rx="2.2" ry="2.7" transform="rotate(-7 9.6 6.6)"/><ellipse cx="14.4" cy="6.6" rx="2.2" ry="2.7" transform="rotate(7 14.4 6.6)"/><ellipse cx="18.8" cy="9.8" rx="2.1" ry="2.6" transform="rotate(18 18.8 9.8)"/><path d="M7.6 19.6c-2.1 0-3.8-1.5-3.8-3.4 0-1.6 1.2-3 2.9-3.3.6-1.9 2.5-3.3 4.8-3.3s4.3 1.4 4.9 3.3c1.6.3 2.8 1.7 2.8 3.3 0 1.9-1.7 3.4-3.8 3.4H7.6z"/></svg>';
		return 'data:image/svg+xml;base64,' . base64_encode( $svg );
	}

	public static function register_menu() {
		add_menu_page(
			'OpenList图床',
			'OpenList图床',
			'upload_files',
			'openlist-photo-bed',
			array( __CLASS__, 'render_gallery_tab' ),
			self::menu_icon_uri(),
			26
		);
		add_submenu_page( 'openlist-photo-bed', '图库', '图库', 'upload_files', 'openlist-photo-bed', array( __CLASS__, 'render_gallery_tab' ) );
		add_submenu_page( 'openlist-photo-bed', '自动水印', '自动水印', 'manage_options', 'openlist-photo-bed-watermark', array( __CLASS__, 'render_watermark_tab' ) );
		add_submenu_page( 'openlist-photo-bed', '图床设置', '图床设置', 'manage_options', 'openlist-photo-bed-settings', array( __CLASS__, 'render_settings_tab' ) );
	}

	public static function render_gallery_tab() {
		self::render_app_page( 'gallery' );
	}

	public static function render_watermark_tab() {
		self::render_app_page( 'watermark' );
	}

	public static function render_settings_tab() {
		self::render_app_page( 'settings' );
	}

	private static function render_watermark_panel( array $o ) {
		$positions = array(
			'tl' => '左上', 'tc' => '中上', 'tr' => '右上',
			'ml' => '左中', 'mc' => '居中', 'mr' => '右中',
			'bl' => '左下', 'bc' => '中下', 'br' => '右下',
		);
		?>
		<div class="opb-wm-layout" id="opb-wm-studio">
			<div class="opb-wm-controls">
				<section class="opb-card">
					<div class="opb-card-head">
						<h2>自动水印</h2>
						<span class="opb-card-sub">上传前在本地自动合成，GIF和SVG保持原图</span>
					</div>

					<label class="opb-field opb-check-field opb-wm-master">
						<input type="checkbox" id="opb-wm-enabled" <?php checked( $o['wm_enabled'], 1 ); ?>>
						<span><strong>上传时自动加水印</strong></span>
					</label>

					<div class="opb-wm-type-grid" id="opb-wm-types" role="radiogroup" aria-label="水印类型">
						<?php
						$wm_types = array(
							'text'       => array( '文字水印', '自定义版权文字' ),
							'image'      => array( '图片水印', 'Logo或透明PNG' ),
							'combo'      => array( '图文水印', 'Logo和文字并排' ),
							'tile_text'  => array( '文字平铺', '斜向铺满整图' ),
							'tile_image' => array( '图片平铺', 'Logo铺满整图' ),
							'frame'      => array( '底部相框', '图片下方加信息条' ),
						);
						foreach ( $wm_types as $tkey => $tmeta ) :
							?>
							<button type="button" class="opb-wm-type-btn<?php echo $o['wm_type'] === $tkey ? ' is-active' : ''; ?>" data-wm-type="<?php echo esc_attr( $tkey ); ?>">
								<strong><?php echo esc_html( $tmeta[0] ); ?></strong>
								<small><?php echo esc_html( $tmeta[1] ); ?></small>
							</button>
						<?php endforeach; ?>
					</div>
					<input type="hidden" id="opb-wm-type" value="<?php echo esc_attr( $o['wm_type'] ); ?>">

					<div class="opb-grid" style="margin-top:14px">
						<label class="opb-field opb-field--wide" data-wm-show="text,combo,tile_text,frame">
							<span>文字内容</span>
							<input type="text" id="opb-wm-text" value="<?php echo esc_attr( $o['wm_text'] ); ?>" placeholder="例如：© {site}">
							<small>可用变量：<code>{site}</code> 站点名、<code>{date}</code> 日期、<code>{year}</code> 年份、<code>{author}</code> 作者</small>
						</label>

						<div class="opb-field opb-field--wide" data-wm-show="image,combo,tile_image,frame">
							<span>水印图片</span>
							<div class="opb-path-readonly-row">
								<input type="url" id="opb-wm-image" value="<?php echo esc_attr( $o['wm_image_url'] ); ?>" placeholder="从媒体库选图或粘贴图片地址">
								<button type="button" class="button button-secondary" id="opb-wm-pick-img">选择图片</button>
								<button type="button" class="button" id="opb-wm-clear-img">清除</button>
							</div>
						</div>

						<div class="opb-field" data-wm-show="text,image,combo">
							<span>位置</span>
							<div class="opb-pos-grid" id="opb-wm-pos-grid">
								<?php foreach ( $positions as $pk => $pl ) : ?>
									<button type="button" class="opb-pos-cell<?php echo $o['wm_position'] === $pk ? ' is-active' : ''; ?>" data-wm-pos="<?php echo esc_attr( $pk ); ?>"><?php echo esc_html( $pl ); ?></button>
								<?php endforeach; ?>
							</div>
							<input type="hidden" id="opb-wm-position" value="<?php echo esc_attr( $o['wm_position'] ); ?>">
						</div>

						<div class="opb-field" data-wm-show="text,image,combo,tile_text,tile_image">
							<span class="opb-range-label">不透明度 <strong id="opb-wm-op-val"><?php echo esc_html( (string) $o['wm_opacity'] ); ?>%</strong></span>
							<input type="range" id="opb-wm-opacity" min="5" max="100" step="1" value="<?php echo esc_attr( (string) $o['wm_opacity'] ); ?>">
							<div data-wm-show="text,combo,tile_text,frame" style="margin-top:10px">
								<span class="opb-range-label">字号大小 <strong id="opb-wm-fs-val"><?php echo esc_html( (string) $o['wm_font_size'] ); ?></strong></span>
								<input type="range" id="opb-wm-fontsize" min="12" max="80" step="1" value="<?php echo esc_attr( (string) $o['wm_font_size'] ); ?>">
							</div>
							<div data-wm-show="image,combo,tile_image" style="margin-top:10px">
								<span class="opb-range-label">图片比例 <strong id="opb-wm-scale-val"><?php echo esc_html( (string) $o['wm_scale'] ); ?>%</strong></span>
								<input type="range" id="opb-wm-scale" min="5" max="60" step="1" value="<?php echo esc_attr( (string) $o['wm_scale'] ); ?>">
							</div>
						</div>

						<label class="opb-field" data-wm-show="frame">
							<span>右侧文字（可选）</span>
							<input type="text" id="opb-wm-subtext" value="<?php echo esc_attr( $o['wm_subtext'] ); ?>" placeholder="{date}">
						</label>

						<label class="opb-field" data-wm-show="frame">
							<span>相框颜色</span>
							<select id="opb-wm-frame-theme">
								<option value="light" <?php selected( $o['wm_frame_theme'], 'light' ); ?>>白色</option>
								<option value="dark" <?php selected( $o['wm_frame_theme'], 'dark' ); ?>>深色</option>
							</select>
						</label>
						<label class="opb-field" data-wm-show="text,image,combo">
							<span class="opb-range-label">边距 <strong id="opb-wm-margin-val"><?php echo esc_html( (string) $o['wm_margin'] ); ?>%</strong></span>
							<input type="range" id="opb-wm-margin" min="1" max="15" step="1" value="<?php echo esc_attr( (string) $o['wm_margin'] ); ?>">
						</label>

						<label class="opb-field" data-wm-show="tile_text">
							<span class="opb-range-label">倾斜角度 <strong id="opb-wm-angle-val"><?php echo esc_html( (string) $o['wm_angle'] ); ?>°</strong></span>
							<input type="range" id="opb-wm-angle" min="-60" max="60" step="1" value="<?php echo esc_attr( (string) $o['wm_angle'] ); ?>">
						</label>

						<label class="opb-field" data-wm-show="tile_text,tile_image">
							<span class="opb-range-label">平铺间距 <strong id="opb-wm-gap-val"><?php echo esc_html( (string) $o['wm_tile_gap'] ); ?>px</strong></span>
							<input type="range" id="opb-wm-gap" min="80" max="400" step="5" value="<?php echo esc_attr( (string) $o['wm_tile_gap'] ); ?>">
						</label>

						<label class="opb-field" data-wm-show="text,combo,tile_text">
							<span>文字配色</span>
							<div class="opb-wm-colors">
								<label><input type="color" id="opb-wm-color" value="<?php echo esc_attr( $o['wm_color'] ); ?>"> <span>主色</span></label>
								<label><input type="color" id="opb-wm-stroke" value="<?php echo esc_attr( $o['wm_stroke_color'] ); ?>"> <span>描边</span></label>
							</div>
						</label>

						<label class="opb-field">
							<span>跳过小图（宽小于此像素不加）</span>
							<input type="number" id="opb-wm-minw" min="0" max="2000" value="<?php echo esc_attr( (string) $o['wm_min_width'] ); ?>">
						</label>

						<label class="opb-field opb-check-field" data-wm-show="text,combo,tile_text">
							<input type="checkbox" id="opb-wm-shadow" <?php checked( $o['wm_shadow'], 1 ); ?>>
							<span>文字阴影</span>
						</label>

						<label class="opb-field opb-check-field" data-wm-show="text,combo">
							<input type="checkbox" id="opb-wm-pill" <?php checked( $o['wm_bg_pill'], 1 ); ?>>
							<span>半透明底框</span>
						</label>
					</div>

					<div class="opb-wm-savebar">
						<span id="opb-wm-status-badge" class="opb-wm-pill-badge"><?php echo $o['wm_enabled'] ? '已开启' : '未开启'; ?></span>
						<button type="button" class="button button-primary button-large" id="opb-wm-save">保存水印设置</button>
					</div>
				</section>
			</div>

			<aside class="opb-wm-preview-col">
				<section class="opb-card opb-wm-preview-card">
					<div class="opb-card-head">
						<h2>效果预览</h2>
						<div class="opb-wm-bg-pills">
							<button type="button" class="opb-preset-chip is-active" data-wm-bg="scenic">风景</button>
							<button type="button" class="opb-preset-chip" data-wm-bg="dark">深色</button>
							<button type="button" class="opb-preset-chip" data-wm-bg="light">浅色</button>
							<label class="opb-preset-chip" style="cursor:pointer">本地图<input type="file" id="opb-wm-test-file" accept="image/*" hidden></label>
						</div>
					</div>
					<div class="opb-wm-canvas-box">
						<canvas id="opb-wm-preview" width="960" height="600"></canvas>
					</div>
					<div class="opb-wm-preview-foot">
						<span id="opb-wm-preview-info">960 × 600 px</span>
					</div>
				</section>
			</aside>
		</div>
		<?php
	}

	public static function render_app_page( $default_tab = '' ) {
		if ( ! current_user_can( 'upload_files' ) ) {
			return;
		}
		$o = self::get();
		$k = self::OPTION_KEY;
		$can_manage = current_user_can( 'manage_options' );
		$is_init = ! empty( $o['initialized'] ) && '' !== trim( (string) $o['api_url'] ) && '' !== trim( (string) $o['base_path'] );
		$req_tab = $default_tab ?: ( isset( $_GET['tab'] ) ? sanitize_key( wp_unslash( (string) $_GET['tab'] ) ) : '' );
		if ( ! in_array( $req_tab, array( 'gallery', 'watermark', 'settings' ), true ) ) {
			$req_tab = ( $is_init || ! $can_manage ) ? 'gallery' : 'settings';
		}
		if ( ! $can_manage && 'gallery' !== $req_tab ) {
			$req_tab = 'gallery';
		}
		$types = self::discover_post_types( is_array( $o['type_dirs'] ?? null ) ? $o['type_dirs'] : array() );
		$types_json = wp_json_encode( $types );
		$logo_url = defined( 'OPB_URL' ) ? OPB_URL . 'assets/img/logo.svg' : '';
		?>
		<div class="wrap opb-app opb-admin" id="opb-app" data-opb-tab="<?php echo esc_attr( $req_tab ); ?>" data-opb-initialized="<?php echo $is_init ? '1' : '0'; ?>" data-opb-types="<?php echo esc_attr( (string) $types_json ); ?>" data-opb-key="<?php echo esc_attr( $k ); ?>">
			<header class="opb-topbar">
				<div class="opb-topbar-brand">
					<img class="opb-brand-logo" src="<?php echo esc_url( $logo_url ); ?>" alt="" width="34" height="34">
					<div class="opb-brand-title">
						<h1>OpenList图床</h1>
						<a class="opb-github-btn" href="https://github.com/YuXia-Net/openlist-photo-bed" target="_blank" rel="noopener noreferrer" title="访问GitHub源代码">
							<svg viewBox="0 0 16 16" width="15" height="15" fill="currentColor" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8z"/></svg>
							<span>GitHub</span>
						</a>
						<?php if ( $is_init ) : ?>
							<span class="opb-conn-pill is-ok"><i aria-hidden="true"></i><?php echo esc_html( $o['base_path'] ); ?></span>
						<?php else : ?>
							<span class="opb-conn-pill is-warn"><i aria-hidden="true"></i>未连接</span>
						<?php endif; ?>
					</div>
				</div>

				<nav class="opb-app-nav" role="tablist" aria-label="功能导航">
					<button type="button" class="opb-nav-tab<?php echo 'gallery' === $req_tab ? ' is-active' : ''; ?>" data-app-tab="gallery">图库</button>
					<?php if ( $can_manage ) : ?>
						<button type="button" class="opb-nav-tab<?php echo 'watermark' === $req_tab ? ' is-active' : ''; ?>" data-app-tab="watermark">自动水印<?php if ( ! empty( $o['wm_enabled'] ) ) : ?><em class="opb-nav-dot" title="已开启"></em><?php endif; ?></button>
						<button type="button" class="opb-nav-tab<?php echo 'settings' === $req_tab ? ' is-active' : ''; ?>" data-app-tab="settings">图床设置</button>
					<?php endif; ?>
				</nav>

				<div class="opb-topbar-acts">
					<?php if ( $can_manage && $is_init ) : ?>
						<button type="button" class="opb-btn opb-ghost-btn" id="opb-rerun-wizard">重新向导</button>
						<button type="button" class="opb-btn opb-btn--primary" id="opb-test-btn">测试连接</button>
					<?php endif; ?>
				</div>
			</header>

			<div id="opb-test-result" class="opb-notice" hidden></div>

			<div class="opb-app-pane" data-app-pane="gallery" <?php echo 'gallery' === $req_tab ? '' : 'hidden'; ?>>
				<?php if ( ! $is_init ) : ?>
					<div class="opb-empty-hero">
						<img src="<?php echo esc_url( $logo_url ); ?>" alt="" width="56" height="56">
						<h2>先连接OpenList</h2>
						<p>填写服务地址并选一个存储目录，之后就能直接传图、管理文件和复制链接。</p>
						<?php if ( $can_manage ) : ?>
							<button type="button" class="button button-primary button-hero" data-jump-tab="settings">去配置</button>
						<?php else : ?>
							<p style="color:#b91c1c">请联系管理员完成配置。</p>
						<?php endif; ?>
					</div>
				<?php else : ?>
					<div id="opb-fm-root" class="opb-fm-shell"></div>
				<?php endif; ?>
			</div>

			<?php if ( $can_manage ) : ?>
			<div class="opb-app-pane" data-app-pane="watermark" <?php echo 'watermark' === $req_tab ? '' : 'hidden'; ?>>
				<?php self::render_watermark_panel( $o ); ?>
			</div>

			<div class="opb-app-pane opb-settings-pane" data-app-pane="settings" <?php echo 'settings' === $req_tab ? '' : 'hidden'; ?>>
				<?php self::render_settings_panel( $o, $k, $is_init, $types ); ?>
			</div>
			<?php endif; ?>
		</div>
		<?php
	}

	private static function render_explorer_box( $id, $initial_chosen = '' ) {
		?>
		<div class="opb-explorer" id="<?php echo esc_attr( $id ); ?>">
			<div class="opb-exp-toolbar">
				<div class="opb-exp-nav">
					<button type="button" class="opb-exp-iconbtn" data-dp-back title="后退" disabled>←</button>
					<button type="button" class="opb-exp-iconbtn" data-dp-up title="返回上级" disabled>↑</button>
					<button type="button" class="opb-exp-iconbtn" data-dp-refresh title="刷新">↻</button>
				</div>
				<div class="opb-exp-addr" data-dp-crumbs>此OpenList</div>
				<button type="button" class="button opb-exp-newbtn" data-dp-mkdir-toggle>+ 新建文件夹</button>
			</div>
			<div class="opb-exp-mkdir-bar" data-dp-mkdir-bar hidden>
				<span>新建文件夹：</span>
				<input type="text" data-dp-mkdir-input placeholder="例如：blog-images（中文将自动转为拼音）">
				<button type="button" class="button button-primary" data-dp-mkdir-ok>创建</button>
				<button type="button" class="button" data-dp-mkdir-cancel>取消</button>
			</div>
			<div class="opb-exp-body">
				<aside class="opb-exp-sidebar">
					<div class="opb-exp-side-title">挂载存储</div>
					<div class="opb-exp-drives" data-dp-drives></div>
				</aside>
				<div class="opb-exp-main">
					<div class="opb-exp-cols">
						<span>名称</span>
						<span>说明</span>
						<span>操作</span>
					</div>
					<div class="opb-exp-list" data-dp-list></div>
				</div>
			</div>
			<div class="opb-exp-foot">
				<span class="opb-exp-hint">单击选中目录，双击打开目录</span>
				<div class="opb-exp-chosen">
					<span>当前已选：</span>
					<code data-dp-chosen><?php echo esc_html( $initial_chosen ?: '未选择' ); ?></code>
				</div>
			</div>
		</div>
		<?php
	}

	private static function render_presets( $target ) {
		?>
		<div class="opb-presets" data-preset-target="<?php echo esc_attr( $target ); ?>">
			<span class="opb-presets-label">快捷方案：</span>
			<button type="button" class="opb-preset-chip" data-preset="blog">博客推荐（按类型+分类）</button>
			<button type="button" class="opb-preset-chip" data-preset="post">独立归档（按类型+分类/标题）</button>
			<button type="button" class="opb-preset-chip" data-preset="date">日期归档（按类型+年月）</button>
			<button type="button" class="opb-preset-chip" data-preset="flat">极简平铺（不区分类型）</button>
		</div>
		<?php
	}

	private static function render_preview_card( $prefix ) {
		?>
		<div class="opb-field opb-field--wide opb-preview-card" id="<?php echo esc_attr( $prefix ); ?>-preview-card">
			<div class="opb-pv-group">
				<div class="opb-pv-row opb-pv-row--format">
					<span class="opb-pv-label">存储模式：</span>
					<div class="opb-pv-formula" id="<?php echo esc_attr( $prefix ); ?>-pv-format"></div>
				</div>
				<div class="opb-pv-row">
					<span class="opb-pv-label">完整链接：</span>
					<div class="opb-pv-copyline">
						<code class="opb-pv-val opb-pv-url" id="<?php echo esc_attr( $prefix ); ?>-pv-full"></code>
						<button type="button" class="opb-pv-copy" data-copy-target="<?php echo esc_attr( $prefix ); ?>-pv-full">复制</button>
					</div>
				</div>
			</div>
			<div class="opb-pv-group opb-pv-group--dest">
				<div class="opb-pv-row opb-pv-row--upload">
					<span class="opb-pv-label" id="<?php echo esc_attr( $prefix ); ?>-pv-upload-label">图片将上传到：</span>
					<div class="opb-pv-upload-list" id="<?php echo esc_attr( $prefix ); ?>-pv-upload"></div>
				</div>
				<div class="opb-pv-row opb-pv-row--examples">
					<span class="opb-pv-label">图片将会这样子分类上传：</span>
					<div class="opb-pv-examples" id="<?php echo esc_attr( $prefix ); ?>-pv-examples"></div>
				</div>
			</div>
		</div>
		<?php
	}

	private static function render_settings_panel( array $o, $k, $is_init, array $types ) {
		?>
			<section class="opb-wizard" id="opb-wizard" <?php echo $is_init ? 'hidden' : ''; ?>>
				<div class="opb-wiz-steps" role="tablist">
					<div class="opb-wiz-step is-active" data-wiz-ind="1"><span>1</span><strong>连接OpenList</strong></div>
					<div class="opb-wiz-step" data-wiz-ind="2"><span>2</span><strong>选择存储目录</strong></div>
					<div class="opb-wiz-step" data-wiz-ind="3"><span>3</span><strong>分类与外链规则</strong></div>
					<div class="opb-wiz-step" data-wiz-ind="4"><span>4</span><strong>压缩与自动水印</strong></div>
				</div>

				<div class="opb-wiz-pane" data-wiz-pane="1">
					<h3>第1步：连接OpenList服务</h3>
					<p class="opb-wiz-desc">填写OpenList根地址与访问凭据。连接成功后，下一步将通过资源管理器列出你的挂载目录供点选，凭据采用AES-256-GCM加密保存。</p>
					<div class="opb-grid">
						<label class="opb-field opb-field--wide">
							<span>服务地址</span>
							<input type="url" id="opb-wiz-url" value="<?php echo esc_attr( $o['api_url'] ); ?>" placeholder="https://pan.example.com" autocomplete="url">
							<small>输入OpenList访问根地址，例如https://pan.example.com，末尾无需斜杠。</small>
						</label>
						<label class="opb-field">
							<span>认证方式</span>
							<select id="opb-wiz-auth">
								<option value="token" <?php selected( $o['auth_mode'], 'token' ); ?>>API令牌（推荐）</option>
								<option value="password" <?php selected( $o['auth_mode'], 'password' ); ?>>账号密码（自动缓存JWT）</option>
							</select>
						</label>
						<label class="opb-field" data-wiz-auth="token">
							<span>API令牌</span>
							<input type="password" id="opb-wiz-token" value="" autocomplete="new-password" placeholder="<?php echo $o['api_token'] ? '已加密保存，留空则保持不变' : '在OpenList后台“设置 → 其他”复制令牌'; ?>">
						</label>
						<label class="opb-field" data-wiz-auth="password">
							<span>用户名</span>
							<input type="text" id="opb-wiz-user" value="<?php echo esc_attr( $o['username'] ); ?>" placeholder="admin">
						</label>
						<label class="opb-field" data-wiz-auth="password">
							<span>密码</span>
							<input type="password" id="opb-wiz-pass" value="" autocomplete="new-password" placeholder="<?php echo $o['password'] ? '已加密保存，留空则保持不变' : '输入OpenList登录密码'; ?>">
						</label>
					</div>
					<div class="opb-wiz-foot">
						<?php if ( $is_init ) : ?><button type="button" class="button" id="opb-wiz-cancel">取消</button><?php endif; ?>
						<button type="button" class="button button-primary button-hero" id="opb-wiz-connect">连接并浏览目录</button>
					</div>
				</div>

				<div class="opb-wiz-pane" data-wiz-pane="2" hidden>
					<h3>第2步：像使用资源管理器一样选择存储目录</h3>
					<p class="opb-wiz-desc">左侧可快速切换挂载盘，右侧单击选中文件夹、双击打开进入；也可以点右上角“+ 新建文件夹”直接创建纯英文图床目录。</p>
					<?php self::render_explorer_box( 'opb-wiz-picker', $o['base_path'] ); ?>
					<div class="opb-wiz-foot">
						<button type="button" class="button" data-wiz-go="1">上一步</button>
						<button type="button" class="button button-primary button-hero" id="opb-wiz-use-dir">使用已选目录，下一步</button>
					</div>
				</div>

				<div class="opb-wiz-pane" data-wiz-pane="3" hidden>
					<h3>第3步：分类目录与外链规则</h3>
					<p class="opb-wiz-desc">设置文章、说说等内容的分类存放方式、文件命名和外链签名偏好，下方可实时预览上传结构。</p>
					<?php self::render_presets( 'wiz' ); ?>
					<div class="opb-grid">
						<label class="opb-field opb-check-field opb-field--wide">
							<input type="checkbox" id="opb-wiz-split" <?php checked( $o['split_post_type'], 1 ); ?>>
							<span>文章、说说、页面分开存放（自动适配自定义文章类型）</span>
						</label>
						<label class="opb-field">
							<span>子目录规则</span>
							<select id="opb-wiz-rule">
								<option value="post_category" <?php selected( $o['path_rule'], 'post_category' ); ?>>按分类</option>
								<option value="category_post" <?php selected( $o['path_rule'], 'category_post' ); ?>>按分类/标题</option>
								<option value="post_slug" <?php selected( $o['path_rule'], 'post_slug' ); ?>>按标题</option>
								<option value="post_id" <?php selected( $o['path_rule'], 'post_id' ); ?>>按文章ID</option>
								<option value="date_ym" <?php selected( $o['path_rule'], 'date_ym' ); ?>>按年/月</option>
								<option value="date_ymd" <?php selected( $o['path_rule'], 'date_ymd' ); ?>>按年/月/日</option>
								<option value="flat" <?php selected( $o['path_rule'], 'flat' ); ?>>不建子目录</option>
							</select>
						</label>
						<label class="opb-field">
							<span>文件命名</span>
							<select id="opb-wiz-namerule">
								<option value="timestamp_rand" <?php selected( $o['name_rule'], 'timestamp_rand' ); ?>>时间+随机字符</option>
								<option value="pinyin_short" <?php selected( $o['name_rule'], 'pinyin_short' ); ?>>原名拼音+短码</option>
								<option value="md5_short" <?php selected( $o['name_rule'], 'md5_short' ); ?>>MD5去重</option>
								<option value="uuid" <?php selected( $o['name_rule'], 'uuid' ); ?>>随机ID</option>
							</select>
						</label>
						<label class="opb-field">
							<span>外链格式</span>
							<select id="opb-wiz-urlmode">
								<option value="direct" <?php selected( $o['url_mode'], 'direct' ); ?>>OpenList直链（/d/）</option>
								<option value="raw_url" <?php selected( $o['url_mode'], 'raw_url' ); ?>>源站直链（raw_url）</option>
								<option value="cdn" <?php selected( $o['url_mode'], 'cdn' ); ?>>自定义域名/CDN</option>
							</select>
						</label>
						<label class="opb-field">
							<span>复制直链偏好（签名参数）</span>
							<select id="opb-wiz-sign">
								<option value="0" <?php selected( (int) $o['include_sign'], 0 ); ?>>不带?sign=签名（推荐，永久直链）</option>
								<option value="1" <?php selected( (int) $o['include_sign'], 1 ); ?>>保留?sign=签名（私有挂载使用）</option>
							</select>
						</label>
						<?php self::render_preview_card( 'opb-wiz' ); ?>
					</div>
					<div class="opb-wiz-foot">
						<button type="button" class="button" data-wiz-go="2">上一步</button>
						<button type="button" class="button button-primary button-hero" data-wiz-go="4">下一步：压缩与水印</button>
					</div>
				</div>

				<div class="opb-wiz-pane" data-wiz-pane="4" hidden>
					<h3>第4步：本地压缩、体积上限与自动水印</h3>
					<p class="opb-wiz-desc">图片压缩、格式转换和水印合成均在浏览器本地完成，不占用服务器PHP性能。保存后随时可在后台细调。</p>
					<div class="opb-grid">
						<label class="opb-field opb-check-field opb-field--wide">
							<input type="checkbox" id="opb-wiz-compress" <?php checked( $o['compress_enabled'], 1 ); ?>>
							<span>上传前在浏览器自动压缩与转码（GIF和SVG自动跳过）</span>
						</label>
						<label class="opb-field">
							<span>输出格式</span>
							<select id="opb-wiz-fmt">
								<option value="webp" <?php selected( $o['output_format'], 'webp' ); ?>>WebP（推荐）</option>
								<option value="avif" <?php selected( $o['output_format'], 'avif' ); ?>>AVIF</option>
								<option value="jpeg" <?php selected( $o['output_format'], 'jpeg' ); ?>>JPEG</option>
								<option value="png" <?php selected( $o['output_format'], 'png' ); ?>>PNG</option>
								<option value="original" <?php selected( $o['output_format'], 'original' ); ?>>原格式</option>
							</select>
						</label>
						<label class="opb-field">
							<span class="opb-range-label">压缩质量 <strong id="opb-wiz-qval"><?php echo esc_html( (string) $o['quality'] ); ?>%</strong></span>
							<input type="range" id="opb-wiz-quality" min="10" max="100" step="1" value="<?php echo esc_attr( (string) $o['quality'] ); ?>">
						</label>
						<label class="opb-field">
							<span>最大宽度（px，0为不限）</span>
							<input type="number" id="opb-wiz-maxw" min="0" max="8192" value="<?php echo esc_attr( (string) $o['max_width'] ); ?>">
						</label>
						<label class="opb-field">
							<span>单文件大小上限（MB）</span>
							<input type="number" id="opb-wiz-maxsize" min="1" max="100" value="<?php echo esc_attr( (string) $o['max_size_mb'] ); ?>">
						</label>
					</div>

					<div class="opb-wiz-wm-box">
						<label class="opb-field opb-check-field opb-wm-master" style="margin-bottom:0">
							<input type="checkbox" id="opb-wiz-wm-enabled" <?php checked( $o['wm_enabled'], 1 ); ?>>
							<span><strong>上传图片时自动添加水印</strong>（可选，后续可在「自动水印」工作台实时预览并细调）</span>
						</label>
						<div class="opb-grid" id="opb-wiz-wm-opts" style="margin-top:12px" <?php echo empty( $o['wm_enabled'] ) ? 'hidden' : ''; ?>>
							<label class="opb-field">
								<span>水印类型</span>
								<select id="opb-wiz-wm-type">
									<option value="text" <?php selected( $o['wm_type'], 'text' ); ?>>文字水印（平放）</option>
									<option value="tile_text" <?php selected( $o['wm_type'], 'tile_text' ); ?>>文字平铺（斜向铺满）</option>
									<option value="frame" <?php selected( $o['wm_type'], 'frame' ); ?>>底部相框（信息条）</option>
									<option value="image" <?php selected( $o['wm_type'], 'image' ); ?>>图片Logo水印（可在水印页选图）</option>
									<option value="combo" <?php selected( $o['wm_type'], 'combo' ); ?>>图文水印</option>
									<option value="tile_image" <?php selected( $o['wm_type'], 'tile_image' ); ?>>图片平铺</option>
								</select>
							</label>
							<label class="opb-field">
								<span>水印位置</span>
								<select id="opb-wiz-wm-pos">
									<option value="br" <?php selected( $o['wm_position'], 'br' ); ?>>右下角（推荐）</option>
									<option value="bl" <?php selected( $o['wm_position'], 'bl' ); ?>>左下角</option>
									<option value="tr" <?php selected( $o['wm_position'], 'tr' ); ?>>右上角</option>
									<option value="tl" <?php selected( $o['wm_position'], 'tl' ); ?>>左上角</option>
									<option value="mc" <?php selected( $o['wm_position'], 'mc' ); ?>>正中央</option>
								</select>
							</label>
							<label class="opb-field">
								<span>水印文字</span>
								<input type="text" id="opb-wiz-wm-text" value="<?php echo esc_attr( $o['wm_text'] ); ?>" placeholder="© {site}">
								<small>支持 <code>{site}</code> <code>{date}</code> <code>{year}</code> <code>{author}</code></small>
							</label>
							<label class="opb-field">
								<span class="opb-range-label">不透明度 <strong id="opb-wiz-wm-opval"><?php echo esc_html( (string) $o['wm_opacity'] ); ?>%</strong></span>
								<input type="range" id="opb-wiz-wm-op" min="5" max="100" step="1" value="<?php echo esc_attr( (string) $o['wm_opacity'] ); ?>">
							</label>
						</div>
					</div>

					<div class="opb-wiz-foot">
						<button type="button" class="button" data-wiz-go="3">上一步</button>
						<button type="button" class="button button-primary button-hero" id="opb-wiz-finish">完成配置</button>
					</div>
				</div>
			</section>

			<form method="post" action="options.php" class="opb-form" id="opb-settings-form" <?php echo $is_init ? '' : 'hidden'; ?>>
				<?php settings_fields( 'opb_group' ); ?>
				<input type="hidden" name="<?php echo esc_attr( $k ); ?>[initialized]" id="opb-initialized" value="<?php echo $is_init ? '1' : '0'; ?>">

				<div class="opb-status-bar">
					<span class="opb-status-dot"></span>
					<div>
						<strong>已连接OpenList</strong>
						<span>服务地址：<code id="opb-bar-url"><?php echo esc_html( $o['api_url'] ); ?></code> · 存储目录：<code id="opb-bar-path"><?php echo esc_html( $o['base_path'] ); ?></code></span>
					</div>
					<button type="button" class="button" id="opb-open-dir-modal">更换目录</button>
				</div>

				<section class="opb-card">
					<div class="opb-card-head">
						<h2>连接与目录</h2>
					</div>
					<div class="opb-grid">
						<label class="opb-field opb-field--wide">
							<span>OpenList地址</span>
							<input type="url" id="opb-api-url" name="<?php echo esc_attr( $k ); ?>[api_url]" value="<?php echo esc_attr( $o['api_url'] ); ?>" placeholder="https://pan.example.com" required>
						</label>
						<label class="opb-field">
							<span>认证方式</span>
							<select id="opb-auth-mode" name="<?php echo esc_attr( $k ); ?>[auth_mode]">
								<option value="token" <?php selected( $o['auth_mode'], 'token' ); ?>>API令牌</option>
								<option value="password" <?php selected( $o['auth_mode'], 'password' ); ?>>账号密码</option>
							</select>
						</label>
						<label class="opb-field" data-opb-auth="token">
							<span>API令牌</span>
							<input type="password" id="opb-api-token" name="<?php echo esc_attr( $k ); ?>[api_token]" value="" autocomplete="new-password" placeholder="<?php echo $o['api_token'] ? '已保存，留空不变' : '粘贴令牌'; ?>">
							<?php if ( $o['api_token'] ) : ?><span class="opb-inline-check"><input type="checkbox" name="<?php echo esc_attr( $k ); ?>[clear_api_token]" value="1"> 清除令牌</span><?php endif; ?>
						</label>
						<label class="opb-field" data-opb-auth="password">
							<span>用户名</span>
							<input type="text" id="opb-username" name="<?php echo esc_attr( $k ); ?>[username]" value="<?php echo esc_attr( $o['username'] ); ?>" placeholder="admin">
						</label>
						<label class="opb-field" data-opb-auth="password">
							<span>密码</span>
							<input type="password" id="opb-password" name="<?php echo esc_attr( $k ); ?>[password]" value="" autocomplete="new-password" placeholder="<?php echo $o['password'] ? '已保存，留空不变' : '输入密码'; ?>">
							<?php if ( $o['password'] ) : ?><span class="opb-inline-check"><input type="checkbox" name="<?php echo esc_attr( $k ); ?>[clear_password]" value="1"> 清除密码</span><?php endif; ?>
						</label>
						<div class="opb-field opb-field--wide">
							<span>存储目录</span>
							<div class="opb-path-readonly-row">
								<input type="text" id="opb-base-path" name="<?php echo esc_attr( $k ); ?>[base_path]" value="<?php echo esc_attr( $o['base_path'] ); ?>" readonly required>
								<button type="button" class="button button-secondary" id="opb-pick-dir-btn">选择目录</button>
							</div>
						</div>
					</div>
				</section>

				<section class="opb-card">
					<div class="opb-card-head">
						<h2>存储规则与外链</h2>
					</div>
					<?php self::render_presets( 'cfg' ); ?>
					<div class="opb-grid">
						<label class="opb-field">
							<span>子目录规则</span>
							<select id="opb-path-rule" name="<?php echo esc_attr( $k ); ?>[path_rule]">
								<option value="post_category" <?php selected( $o['path_rule'], 'post_category' ); ?>>按分类</option>
								<option value="category_post" <?php selected( $o['path_rule'], 'category_post' ); ?>>按分类/标题</option>
								<option value="post_slug" <?php selected( $o['path_rule'], 'post_slug' ); ?>>按标题</option>
								<option value="post_id" <?php selected( $o['path_rule'], 'post_id' ); ?>>按文章ID</option>
								<option value="date_ym" <?php selected( $o['path_rule'], 'date_ym' ); ?>>按年/月</option>
								<option value="date_ymd" <?php selected( $o['path_rule'], 'date_ymd' ); ?>>按年/月/日</option>
								<option value="flat" <?php selected( $o['path_rule'], 'flat' ); ?>>不建子目录</option>
								<option value="custom" <?php selected( $o['path_rule'], 'custom' ); ?>>自定义模板</option>
							</select>
						</label>
						<label class="opb-field" data-opb-rule="custom">
							<span>路径模板</span>
							<input type="text" id="opb-custom-tpl" name="<?php echo esc_attr( $k ); ?>[custom_template]" value="<?php echo esc_attr( $o['custom_template'] ); ?>" placeholder="{type}/{category}/{post_pinyin}">
							<small>{type} {category} {year} {month} {day} {post_id} {post_pinyin} {user}</small>
						</label>
						<label class="opb-field">
							<span>文件命名</span>
							<select id="opb-name-rule" name="<?php echo esc_attr( $k ); ?>[name_rule]">
								<option value="timestamp_rand" <?php selected( $o['name_rule'], 'timestamp_rand' ); ?>>时间+随机字符</option>
								<option value="pinyin_short" <?php selected( $o['name_rule'], 'pinyin_short' ); ?>>原名拼音+短码</option>
								<option value="md5_short" <?php selected( $o['name_rule'], 'md5_short' ); ?>>MD5去重</option>
								<option value="uuid" <?php selected( $o['name_rule'], 'uuid' ); ?>>随机ID</option>
							</select>
						</label>
						<label class="opb-field">
							<span>外链格式</span>
							<select id="opb-url-mode" name="<?php echo esc_attr( $k ); ?>[url_mode]">
								<option value="direct" <?php selected( $o['url_mode'], 'direct' ); ?>>OpenList直链（/d/）</option>
								<option value="raw_url" <?php selected( $o['url_mode'], 'raw_url' ); ?>>源站直链（raw_url）</option>
								<option value="cdn" <?php selected( $o['url_mode'], 'cdn' ); ?>>自定义域名/CDN</option>
							</select>
						</label>
						<label class="opb-field">
							<span>复制直链偏好（签名参数）</span>
							<select id="opb-include-sign" name="<?php echo esc_attr( $k ); ?>[include_sign]">
								<option value="0" <?php selected( (int) $o['include_sign'], 0 ); ?>>不带?sign=签名（推荐，永久直链）</option>
								<option value="1" <?php selected( (int) $o['include_sign'], 1 ); ?>>保留?sign=签名（私有挂载/开启签名校验时用）</option>
							</select>
							<small>控制图库复制直链、编辑器插图和外链生成时是否附带OpenList签名参数。</small>
						</label>
						<label class="opb-field">
							<span>图库快捷复制默认格式</span>
							<select id="opb-copy-format" name="<?php echo esc_attr( $k ); ?>[copy_format]">
								<option value="url" <?php selected( $o['copy_format'] ?? 'url', 'url' ); ?>>直链（https://...）</option>
								<option value="markdown" <?php selected( $o['copy_format'] ?? 'url', 'markdown' ); ?>>Markdown（![名称](链接)）</option>
								<option value="html" <?php selected( $o['copy_format'] ?? 'url', 'html' ); ?>>HTML（&lt;img src="..."&gt;）</option>
							</select>
							<small>点击图库卡片上的快捷复制按钮时优先复制此格式。</small>
						</label>
						<label class="opb-field opb-check-field">
							<input type="hidden" name="<?php echo esc_attr( $k ); ?>[split_post_type]" value="0">
							<input type="checkbox" id="opb-split-type" name="<?php echo esc_attr( $k ); ?>[split_post_type]" value="1" <?php checked( $o['split_post_type'], 1 ); ?>>
							<span>文章、说说、页面分开存放</span>
						</label>
						<label class="opb-field" data-opb-url="cdn">
							<span>自定义域名</span>
							<input type="url" id="opb-cdn-domain" name="<?php echo esc_attr( $k ); ?>[cdn_domain]" value="<?php echo esc_attr( $o['cdn_domain'] ); ?>" placeholder="https://img.example.com">
						</label>
						<div class="opb-field" data-opb-url="cdn">
							<span>移除挂载前缀（可选）</span>
							<div class="opb-path-readonly-row">
								<input type="text" id="opb-strip-prefix" name="<?php echo esc_attr( $k ); ?>[strip_prefix]" value="<?php echo esc_attr( $o['strip_prefix'] ); ?>" placeholder="/r2" readonly>
								<button type="button" class="button" id="opb-auto-strip">提取</button>
								<button type="button" class="button" id="opb-clear-strip">清除</button>
							</div>
						</div>
						<?php self::render_preview_card( 'opb-cfg' ); ?>
					</div>

					<details class="opb-fold">
						<summary>各内容类型目录名与自动建目录</summary>
						<div class="opb-grid" style="margin-top:12px">
							<div class="opb-field opb-field--wide opb-cpt-panel" data-opb-split="1">
								<div class="opb-cpt-head">
									<span>各内容类型目录名</span>
									<button type="button" class="button button-small" id="opb-add-cpt-btn">+ 添加类型</button>
								</div>
								<div class="opb-type-dirs" id="opb-type-dirs-list">
									<?php foreach ( $types as $t ) : ?>
										<div class="opb-cpt-item" data-cpt-slug="<?php echo esc_attr( $t['slug'] ); ?>" data-cpt-label="<?php echo esc_attr( $t['label'] ); ?>" data-cpt-hastax="<?php echo $t['has_taxonomy'] ? '1' : '0'; ?>">
											<div class="opb-cpt-title">
												<strong><?php echo esc_html( $t['label'] ); ?></strong>
												<code><?php echo esc_html( $t['slug'] ); ?></code>
												<?php if ( ! $t['detected'] ) : ?>
													<button type="button" class="opb-cpt-del" title="移除">×</button>
												<?php endif; ?>
											</div>
											<input type="text" class="opb-cpt-input" name="<?php echo esc_attr( $k ); ?>[type_dirs][<?php echo esc_attr( $t['slug'] ); ?>]" value="<?php echo esc_attr( $t['dir'] ); ?>" placeholder="<?php echo esc_attr( self::default_dir_for_post_type( $t['slug'] ) ); ?>">
										</div>
									<?php endforeach; ?>
								</div>
								<div class="opb-cpt-addbar" id="opb-cpt-addbar" hidden>
									<input type="text" id="opb-new-cpt-slug" placeholder="类型标识，如 product">
									<input type="text" id="opb-new-cpt-dir" placeholder="目录名，如 products">
									<button type="button" class="button button-primary" id="opb-new-cpt-ok">添加</button>
									<button type="button" class="button" id="opb-new-cpt-cancel">取消</button>
								</div>
							</div>
							<label class="opb-field opb-check-field">
								<input type="hidden" name="<?php echo esc_attr( $k ); ?>[auto_mkdir]" value="0">
								<input type="checkbox" name="<?php echo esc_attr( $k ); ?>[auto_mkdir]" value="1" <?php checked( $o['auto_mkdir'], 1 ); ?>>
								<span>自动创建不存在的子目录</span>
							</label>
						</div>
					</details>
				</section>

				<section class="opb-card">
					<div class="opb-card-head">
						<h2>图片压缩与上传限制</h2>
					</div>
					<div class="opb-grid">
						<label class="opb-field opb-check-field">
							<input type="hidden" name="<?php echo esc_attr( $k ); ?>[compress_enabled]" value="0">
							<input type="checkbox" name="<?php echo esc_attr( $k ); ?>[compress_enabled]" value="1" <?php checked( $o['compress_enabled'], 1 ); ?>>
							<span>上传前自动压缩</span>
						</label>
						<label class="opb-field">
							<span>输出格式</span>
							<select id="opb-output-format" name="<?php echo esc_attr( $k ); ?>[output_format]">
								<option value="webp" <?php selected( $o['output_format'], 'webp' ); ?>>WebP（推荐）</option>
								<option value="avif" <?php selected( $o['output_format'], 'avif' ); ?>>AVIF</option>
								<option value="jpeg" <?php selected( $o['output_format'], 'jpeg' ); ?>>JPEG</option>
								<option value="png" <?php selected( $o['output_format'], 'png' ); ?>>PNG</option>
								<option value="original" <?php selected( $o['output_format'], 'original' ); ?>>原格式</option>
							</select>
						</label>
						<label class="opb-field">
							<span class="opb-range-label">压缩质量 <strong id="opb-quality-badge"><?php echo esc_html( (string) $o['quality'] ); ?>%</strong></span>
							<input type="range" id="opb-quality-range" min="10" max="100" step="1" name="<?php echo esc_attr( $k ); ?>[quality]" value="<?php echo esc_attr( $o['quality'] ); ?>">
						</label>
						<label class="opb-field">
							<span>最大宽度（px，0为不限）</span>
							<input type="number" min="0" max="8192" name="<?php echo esc_attr( $k ); ?>[max_width]" value="<?php echo esc_attr( $o['max_width'] ); ?>">
						</label>
						<label class="opb-field">
							<span>单文件上限（MB）</span>
							<input type="number" min="1" max="100" name="<?php echo esc_attr( $k ); ?>[max_size_mb]" value="<?php echo esc_attr( $o['max_size_mb'] ); ?>">
						</label>
						<label class="opb-field">
							<span>允许的格式</span>
							<input type="text" name="<?php echo esc_attr( $k ); ?>[allowed_exts]" value="<?php echo esc_attr( $o['allowed_exts'] ); ?>" placeholder="jpg,jpeg,png,webp,avif,gif">
						</label>
						<label class="opb-field opb-check-field">
							<input type="hidden" name="<?php echo esc_attr( $k ); ?>[preserve_gif_svg]" value="0">
							<input type="checkbox" name="<?php echo esc_attr( $k ); ?>[preserve_gif_svg]" value="1" <?php checked( $o['preserve_gif_svg'], 1 ); ?>>
							<span>跳过压缩GIF和SVG</span>
						</label>
						<label class="opb-field opb-check-field">
							<input type="hidden" name="<?php echo esc_attr( $k ); ?>[lazy_load]" value="0">
							<input type="checkbox" name="<?php echo esc_attr( $k ); ?>[lazy_load]" value="1" <?php checked( $o['lazy_load'], 1 ); ?>>
							<span>经典编辑器插图加 loading="lazy"</span>
						</label>
					</div>
				</section>

				<div class="opb-sticky-bar" id="opb-sticky-bar">
					<span class="opb-dirty-hint" id="opb-dirty-hint">已保存</span>
					<div class="opb-sticky-actions">
						<button type="button" class="button" id="opb-sticky-test">测试连接</button>
						<?php submit_button( '保存设置', 'primary large', 'submit', false ); ?>
					</div>
				</div>
			</form>

			<div class="opb-modal-backdrop" id="opb-dir-modal" hidden>
				<div class="opb-modal opb-modal--explorer" role="dialog" aria-modal="true" aria-label="选择存储目录">
					<div class="opb-modal-head">
						<strong>选择OpenList存储目录</strong>
						<button type="button" class="opb-close" id="opb-dir-modal-close" aria-label="关闭">×</button>
					</div>
					<div class="opb-modal-body">
						<?php self::render_explorer_box( 'opb-modal-picker', $o['base_path'] ); ?>
					</div>
					<div class="opb-modal-foot">
						<span class="opb-status" id="opb-dir-modal-status">请选择一个挂载目录作为图床根目录</span>
						<div class="opb-foot-actions">
							<button type="button" class="opb-btn" id="opb-dir-modal-cancel">取消</button>
							<button type="button" class="opb-btn opb-btn--primary" id="opb-dir-modal-confirm">确定</button>
						</div>
					</div>
				</div>
			</div>
		<?php
	}
}
