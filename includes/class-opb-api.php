<?php
if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class OPB_API {
	private $opts;
	private $base_url;

	public function __construct( array $opts ) {
		$this->opts = $opts;
		$this->base_url = untrailingslashit( trim( (string) ( $opts['api_url'] ?? '' ) ) );
	}

	public static function validate_endpoint_url( $url ) {
		$url = untrailingslashit( trim( (string) $url ) );
		if ( '' === $url ) {
			return new WP_Error( 'opb_no_url', '请输入OpenList服务地址。' );
		}
		$parts = wp_parse_url( $url );
		if ( ! is_array( $parts ) || empty( $parts['scheme'] ) || empty( $parts['host'] ) ) {
			return new WP_Error( 'opb_bad_url', '服务地址格式无效，需包含http://或https://。' );
		}
		$scheme = strtolower( (string) $parts['scheme'] );
		if ( ! in_array( $scheme, array( 'http', 'https' ), true ) ) {
			return new WP_Error( 'opb_bad_scheme', '仅支持http://或https://协议。' );
		}
		if ( ! empty( $parts['user'] ) || ! empty( $parts['pass'] ) ) {
			return new WP_Error( 'opb_url_cred', '服务地址中不可包含认证凭据。' );
		}
		$host = strtolower( trim( (string) $parts['host'], '[]' ) );
		if ( in_array( $host, array( '0.0.0.0', 'metadata.google.internal', 'metadata.goog', '169.254.169.254' ), true ) ) {
			return new WP_Error( 'opb_blocked_host', '该目标地址受安全策略限制，禁止访问。' );
		}
		if ( filter_var( $host, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4 ) ) {
			if ( 0 === strpos( $host, '169.254.' ) || 0 === strpos( $host, '0.' ) ) {
				return new WP_Error( 'opb_blocked_ip', '该IP地址受安全策略限制，禁止访问。' );
			}
		}
		if ( filter_var( $host, FILTER_VALIDATE_IP, FILTER_FLAG_IPV6 ) ) {
			if ( 0 === strpos( $host, 'fe80:' ) || '::' === $host ) {
				return new WP_Error( 'opb_blocked_ip', '该IPv6地址受安全策略限制，禁止访问。' );
			}
		}
		return $url;
	}

	public static function sanitize_remote_path( $path ) {
		$path = str_replace( array( "\0", '\\' ), array( '', '/' ), trim( (string) $path ) );
		$path = preg_replace( '/[\x00-\x1F\x7F]/', '', $path );
		$segs = array();
		foreach ( explode( '/', $path ) as $seg ) {
			$seg = trim( $seg );
			if ( '' === $seg || '.' === $seg ) {
				continue;
			}
			if ( '..' === $seg ) {
				array_pop( $segs );
				continue;
			}
			$segs[] = $seg;
		}
		return '/' . implode( '/', $segs );
	}

	public static function is_within_base( $path, $base ) {
		$raw = (string) $path;
		if ( false !== strpos( $raw, "\0" ) || preg_match( '#(^|[\\\\/])\.\.([\\\\/]|$)#', $raw ) ) {
			return false;
		}
		$p = self::sanitize_remote_path( $raw );
		$b = self::sanitize_remote_path( $base );
		if ( '/' === $b ) {
			return true;
		}
		return $p === $b || 0 === strpos( $p, $b . '/' );
	}

	private function token_cache_key() {
		return 'opb_jwt_' . hash( 'sha256', $this->base_url . '|' . (string) ( $this->opts['username'] ?? '' ) );
	}

	public function get_token( $force_refresh = false ) {
		$valid_url = self::validate_endpoint_url( $this->base_url );
		if ( is_wp_error( $valid_url ) ) {
			return $valid_url;
		}
		$this->base_url = $valid_url;

		if ( 'token' === ( $this->opts['auth_mode'] ?? 'token' ) ) {
			$token = trim( (string) ( $this->opts['api_token'] ?? '' ) );
			if ( '' === $token ) {
				return new WP_Error( 'opb_no_token', '请输入OpenList API令牌。' );
			}
			return $token;
		}

		$cache_key = $this->token_cache_key();
		if ( ! $force_refresh ) {
			$cached = get_transient( $cache_key );
			if ( is_string( $cached ) && '' !== $cached ) {
				return $cached;
			}
		}

		$username = trim( (string) ( $this->opts['username'] ?? '' ) );
		$password = (string) ( $this->opts['password'] ?? '' );
		if ( '' === $username || '' === $password ) {
			return new WP_Error( 'opb_no_cred', '请输入OpenList用户名和密码，或切换为API令牌认证。' );
		}

		$res = wp_remote_post( $this->base_url . '/api/auth/login', array(
			'timeout'             => 15,
			'redirection'         => 2,
			'limit_response_size' => 1048576,
			'headers'             => array( 'Content-Type' => 'application/json' ),
			'body'                => wp_json_encode( array( 'username' => $username, 'password' => $password ) ),
		) );
		if ( is_wp_error( $res ) ) {
			return new WP_Error( 'opb_login_http', '连接OpenList失败：' . $res->get_error_message() );
		}
		$json = json_decode( (string) wp_remote_retrieve_body( $res ), true );
		if ( ! is_array( $json ) || 200 !== (int) ( $json['code'] ?? 0 ) || empty( $json['data']['token'] ) ) {
			$msg = is_array( $json ) && ! empty( $json['message'] ) ? $json['message'] : 'HTTP ' . wp_remote_retrieve_response_code( $res );
			return new WP_Error( 'opb_login_fail', 'OpenList认证失败：' . $msg );
		}

		$token = (string) $json['data']['token'];
		set_transient( $cache_key, $token, 12 * HOUR_IN_SECONDS );
		return $token;
	}

	private function request_json( $endpoint, $payload, $retry = true ) {
		$token = $this->get_token( false );
		if ( is_wp_error( $token ) ) {
			return $token;
		}
		$res = wp_remote_post( $this->base_url . $endpoint, array(
			'timeout'             => 20,
			'redirection'         => 2,
			'limit_response_size' => 2097152,
			'headers'             => array(
				'Authorization' => $token,
				'Content-Type'  => 'application/json',
			),
			'body'                => wp_json_encode( $payload ),
		) );
		if ( is_wp_error( $res ) ) {
			return new WP_Error( 'opb_http', '请求OpenList失败：' . $res->get_error_message() );
		}
		$json = json_decode( (string) wp_remote_retrieve_body( $res ), true );
		if ( ! is_array( $json ) ) {
			return new WP_Error( 'opb_bad_json', 'OpenList响应格式异常（HTTP ' . wp_remote_retrieve_response_code( $res ) . '）。' );
		}
		if ( 401 === (int) ( $json['code'] ?? 0 ) && $retry && 'password' === ( $this->opts['auth_mode'] ?? 'token' ) ) {
			delete_transient( $this->token_cache_key() );
			return $this->request_json( $endpoint, $payload, false );
		}
		return $json;
	}

	public function make_dir( $dir ) {
		$dir = OPB_Pinyin::normalize_path( $dir );
		if ( '/' === $dir ) {
			return new WP_Error( 'opb_bad_dir', '文件夹名称不能为空。' );
		}
		$res = $this->request_json( '/api/fs/mkdir', array( 'path' => $dir ) );
		if ( is_wp_error( $res ) ) {
			return $res;
		}
		if ( 200 !== (int) ( $res['code'] ?? 0 ) ) {
			return new WP_Error( 'opb_mkdir_fail', '创建文件夹失败：' . ( $res['message'] ?? '未知错误' ) );
		}
		return array( 'path' => $dir );
	}

	public function ensure_dir( $dir ) {
		$dir = self::sanitize_remote_path( $dir );
		if ( '/' === $dir ) {
			return true;
		}
		$check = $this->request_json( '/api/fs/get', array( 'path' => $dir, 'password' => '' ) );
		if ( ! is_wp_error( $check ) && 200 === (int) ( $check['code'] ?? 0 ) ) {
			return true;
		}
		$base = self::sanitize_remote_path( (string) ( $this->opts['base_path'] ?? '/' ) );
		$rel = ( '/' !== $base && 0 === strpos( $dir, $base . '/' ) ) ? substr( $dir, strlen( $base ) ) : $dir;
		$acc = ( '/' !== $base && 0 === strpos( $dir, $base . '/' ) ) ? $base : '';
		$parts = array_values( array_filter( explode( '/', trim( $rel, '/' ) ) ) );
		foreach ( $parts as $idx => $seg ) {
			$acc .= '/' . $seg;
			if ( '' === $base || '/' === $base ) {
				if ( 0 === $idx ) {
					continue;
				}
			}
			$this->request_json( '/api/fs/mkdir', array( 'path' => $acc ) );
		}
		return true;
	}

	public function upload_image( $remote_path, $binary, $retry = true ) {
		$token = $this->get_token( false );
		if ( is_wp_error( $token ) ) {
			return $token;
		}
		$remote_path = self::sanitize_remote_path( $remote_path );
		if ( ! empty( $this->opts['auto_mkdir'] ) ) {
			$dir = dirname( $remote_path );
			if ( '.' !== $dir && '/' !== $dir ) {
				$this->ensure_dir( $dir );
			}
		}

		$encoded_path = implode( '/', array_map( 'rawurlencode', explode( '/', $remote_path ) ) );
		$res = wp_remote_request( $this->base_url . '/api/fs/put', array(
			'method'              => 'PUT',
			'timeout'             => 60,
			'redirection'         => 2,
			'limit_response_size' => 1048576,
			'headers'             => array(
				'Authorization'  => $token,
				'File-Path'      => $encoded_path,
				'As-Task'        => 'false',
				'Content-Type'   => 'application/octet-stream',
				'Content-Length' => (string) strlen( $binary ),
			),
			'body'                => $binary,
		) );
		if ( is_wp_error( $res ) ) {
			return new WP_Error( 'opb_put_http', '上传至OpenList失败：' . $res->get_error_message() );
		}
		$json = json_decode( (string) wp_remote_retrieve_body( $res ), true );
		if ( is_array( $json ) && 401 === (int) ( $json['code'] ?? 0 ) && $retry && 'password' === ( $this->opts['auth_mode'] ?? 'token' ) ) {
			delete_transient( $this->token_cache_key() );
			return $this->upload_image( $remote_path, $binary, false );
		}
		if ( ! is_array( $json ) || 200 !== (int) ( $json['code'] ?? 0 ) ) {
			$msg = is_array( $json ) && ! empty( $json['message'] ) ? $json['message'] : 'HTTP ' . wp_remote_retrieve_response_code( $res );
			return new WP_Error( 'opb_put_fail', 'OpenList上传失败：' . $msg );
		}

		$raw_url = '';
		$sign = '';
		if ( 'raw_url' === ( $this->opts['url_mode'] ?? 'direct' ) || ! empty( $this->opts['include_sign'] ) ) {
			$info = $this->request_json( '/api/fs/get', array( 'path' => $remote_path, 'password' => '' ) );
			if ( ! is_wp_error( $info ) && 200 === (int) ( $info['code'] ?? 0 ) && is_array( $info['data'] ?? null ) ) {
				$raw_url = (string) ( $info['data']['raw_url'] ?? '' );
				$sign = (string) ( $info['data']['sign'] ?? '' );
			}
		}

		return array(
			'url'     => $this->build_public_url( $remote_path, $raw_url, $sign ),
			'raw_url' => $raw_url,
			'path'    => $remote_path,
		);
	}

	public function build_public_url( $remote_path, $raw_url = '', $sign = '' ) {
		$mode = (string) ( $this->opts['url_mode'] ?? 'direct' );
		if ( 'raw_url' === $mode && '' !== $raw_url ) {
			return esc_url_raw( $raw_url, array( 'http', 'https' ) );
		}

		$clean_path = self::sanitize_remote_path( $remote_path );
		if ( 'cdn' === $mode ) {
			$cdn = untrailingslashit( trim( (string) ( $this->opts['cdn_domain'] ?? '' ) ) );
			$strip = '' !== trim( (string) ( $this->opts['strip_prefix'] ?? '' ) ) ? self::sanitize_remote_path( (string) $this->opts['strip_prefix'] ) : '';
			$rel = $clean_path;
			if ( '' !== $strip && '/' !== $strip && 0 === strpos( $rel, $strip . '/' ) ) {
				$rel = substr( $rel, strlen( $strip ) );
			}
			if ( '' !== $cdn ) {
				$cdn_url = $cdn . $rel;
				if ( ! empty( $this->opts['include_sign'] ) && '' !== $sign ) {
					$cdn_url .= '?sign=' . rawurlencode( $sign );
				}
				return esc_url_raw( $cdn_url, array( 'http', 'https' ) );
			}
		}

		$url = $this->base_url . '/d' . $clean_path;
		if ( ! empty( $this->opts['include_sign'] ) && '' !== $sign ) {
			$url .= '?sign=' . rawurlencode( $sign );
		}
		return esc_url_raw( $url, array( 'http', 'https' ) );
	}

	public function list_dir( $dir, $page = 1, $per_page = 100, $dirs_only = false, $refresh = false ) {
		$dir = self::sanitize_remote_path( $dir );
		$res = $this->request_json( '/api/fs/list', array(
			'path'     => $dir,
			'password' => '',
			'page'     => $page,
			'per_page' => $per_page,
			'refresh'  => (bool) ( $dirs_only || $refresh ),
		) );
		if ( is_wp_error( $res ) ) {
			return $res;
		}
		if ( 200 !== (int) ( $res['code'] ?? 0 ) ) {
			return new WP_Error( 'opb_list_fail', '读取目录失败：' . ( $res['message'] ?? '未知错误' ) );
		}

		$items = array();
		$content = is_array( $res['data']['content'] ?? null ) ? $res['data']['content'] : array();
		$img_exts = array( 'jpg', 'jpeg', 'png', 'webp', 'avif', 'gif', 'svg' );
		foreach ( $content as $row ) {
			$name = (string) ( $row['name'] ?? '' );
			if ( '' === $name || '.' === $name || '..' === $name ) {
				continue;
			}
			$is_dir = ! empty( $row['is_dir'] );
			if ( $dirs_only && ! $is_dir ) {
				continue;
			}
			$ext = strtolower( pathinfo( $name, PATHINFO_EXTENSION ) );
			if ( ! $is_dir && ! in_array( $ext, $img_exts, true ) ) {
				continue;
			}
			$full_path = rtrim( $dir, '/' ) . '/' . $name;
			$sign = (string) ( $row['sign'] ?? '' );
			$is_ascii = 1 === preg_match( '/^[A-Za-z0-9\/_.-]+$/', $full_path );
			$items[] = array(
				'name'     => $name,
				'path'     => $full_path,
				'is_dir'   => $is_dir,
				'is_ascii' => $is_ascii,
				'size'     => (int) ( $row['size'] ?? 0 ),
				'modified' => (string) ( $row['modified'] ?? '' ),
				'thumb'    => $dirs_only ? '' : esc_url_raw( (string) ( $row['thumb'] ?? '' ), array( 'http', 'https' ) ),
				'url'      => $is_dir ? '' : $this->build_public_url( $full_path, (string) ( $row['raw_url'] ?? '' ), $sign ),
			);
		}
		return array(
			'path'  => $dir,
			'total' => (int) ( $res['data']['total'] ?? count( $items ) ),
			'items' => $items,
		);
	}

	private static function sanitize_item_names( array $names ) {
		$out = array();
		foreach ( $names as $n ) {
			$n = trim( (string) $n );
			if ( '' === $n || '.' === $n || '..' === $n || false !== strpos( $n, '/' ) || false !== strpos( $n, '\\' ) || false !== strpos( $n, "\0" ) ) {
				continue;
			}
			$out[] = $n;
		}
		return array_values( array_unique( $out ) );
	}

	public function remove_items( $dir, array $names ) {
		$dir = self::sanitize_remote_path( $dir );
		$clean = self::sanitize_item_names( $names );
		if ( empty( $clean ) ) {
			return new WP_Error( 'opb_bad_name', '文件名不合法。' );
		}
		$res = $this->request_json( '/api/fs/remove', array(
			'dir'   => $dir,
			'names' => $clean,
		) );
		if ( is_wp_error( $res ) ) {
			return $res;
		}
		if ( 200 !== (int) ( $res['code'] ?? 0 ) ) {
			return new WP_Error( 'opb_del_fail', '删除失败：' . ( $res['message'] ?? '未知错误' ) );
		}
		return true;
	}

	public function remove_file( $dir, $name ) {
		return $this->remove_items( $dir, array( $name ) );
	}

	public function rename_item( $path, $new_name ) {
		$path = self::sanitize_remote_path( $path );
		$clean = self::sanitize_item_names( array( $new_name ) );
		if ( '/' === $path || empty( $clean ) ) {
			return new WP_Error( 'opb_bad_name', '目标名称不合法。' );
		}
		$res = $this->request_json( '/api/fs/rename', array(
			'path' => $path,
			'name' => $clean[0],
		) );
		if ( is_wp_error( $res ) ) {
			return $res;
		}
		if ( 200 !== (int) ( $res['code'] ?? 0 ) ) {
			return new WP_Error( 'opb_rename_fail', '重命名失败：' . ( $res['message'] ?? '未知错误' ) );
		}
		$parent = dirname( $path );
		$new_path = ( '/' === $parent || '.' === $parent ? '' : rtrim( $parent, '/' ) ) . '/' . $clean[0];
		return array( 'path' => $new_path, 'name' => $clean[0] );
	}

	public function move_items( $src_dir, $dst_dir, array $names ) {
		$src = self::sanitize_remote_path( $src_dir );
		$dst = self::sanitize_remote_path( $dst_dir );
		$clean = self::sanitize_item_names( $names );
		if ( empty( $clean ) ) {
			return new WP_Error( 'opb_bad_name', '请选择要移动的项目。' );
		}
		if ( $src === $dst ) {
			return new WP_Error( 'opb_same_dir', '目标目录与当前目录相同。' );
		}
		$res = $this->request_json( '/api/fs/move', array(
			'src_dir' => $src,
			'dst_dir' => $dst,
			'names'   => $clean,
		) );
		if ( is_wp_error( $res ) ) {
			return $res;
		}
		if ( 200 !== (int) ( $res['code'] ?? 0 ) ) {
			return new WP_Error( 'opb_move_fail', '移动失败：' . ( $res['message'] ?? '未知错误' ) );
		}
		return true;
	}

	public function copy_items( $src_dir, $dst_dir, array $names ) {
		$src = self::sanitize_remote_path( $src_dir );
		$dst = self::sanitize_remote_path( $dst_dir );
		$clean = self::sanitize_item_names( $names );
		if ( empty( $clean ) ) {
			return new WP_Error( 'opb_bad_name', '请选择要复制的项目。' );
		}
		$res = $this->request_json( '/api/fs/copy', array(
			'src_dir' => $src,
			'dst_dir' => $dst,
			'names'   => $clean,
		) );
		if ( is_wp_error( $res ) ) {
			return $res;
		}
		if ( 200 !== (int) ( $res['code'] ?? 0 ) ) {
			return new WP_Error( 'opb_copy_fail', '复制失败：' . ( $res['message'] ?? '未知错误' ) );
		}
		return true;
	}

	public function fetch_file_binary( $remote_path ) {
		$remote_path = self::sanitize_remote_path( $remote_path );
		$info = $this->request_json( '/api/fs/get', array( 'path' => $remote_path, 'password' => '' ) );
		if ( is_wp_error( $info ) ) {
			return $info;
		}
		if ( 200 !== (int) ( $info['code'] ?? 0 ) || ! is_array( $info['data'] ?? null ) ) {
			return new WP_Error( 'opb_get_fail', '读取远程文件失败：' . ( $info['message'] ?? '文件不存在' ) );
		}
		$raw_url = (string) ( $info['data']['raw_url'] ?? '' );
		$sign = (string) ( $info['data']['sign'] ?? '' );
		$download_url = '' !== $raw_url ? $raw_url : ( $this->base_url . '/d' . $remote_path . ( '' !== $sign ? '?sign=' . rawurlencode( $sign ) : '' ) );
		$checked = self::validate_endpoint_url( $download_url );
		if ( is_wp_error( $checked ) ) {
			return $checked;
		}
		$res = wp_remote_get( $checked, array(
			'timeout'             => 30,
			'redirection'         => 3,
			'limit_response_size' => 12582912,
		) );
		if ( is_wp_error( $res ) ) {
			return new WP_Error( 'opb_fetch_http', '下载远程图片失败：' . $res->get_error_message() );
		}
		$code = (int) wp_remote_retrieve_response_code( $res );
		$body = (string) wp_remote_retrieve_body( $res );
		if ( $code < 200 || $code >= 300 || '' === $body ) {
			return new WP_Error( 'opb_fetch_bad', '下载远程图片失败（HTTP ' . $code . '）。' );
		}
		return array(
			'binary' => $body,
			'mime'   => (string) wp_remote_retrieve_header( $res, 'content-type' ),
		);
	}

	public function test_connection() {
		$token = $this->get_token( true );
		if ( is_wp_error( $token ) ) {
			return $token;
		}
		$dir = self::sanitize_remote_path( (string) ( $this->opts['base_path'] ?? '/' ) );
		$res = $this->request_json( '/api/fs/get', array( 'path' => $dir, 'password' => '' ) );
		if ( is_wp_error( $res ) ) {
			return $res;
		}
		if ( 200 === (int) ( $res['code'] ?? 0 ) ) {
			return array( 'message' => '连接成功。存储目录' . $dir . '访问正常。' );
		}
		return array( 'message' => '认证成功，但存储目录' . $dir . '不存在，请重新选择或新建目录。' );
	}
}
