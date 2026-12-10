<?php
if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class OPB_Pinyin {
	private static $gb_table = null;

	private static $extra = array(
		'喵' => 'miao', '哒' => 'da', '喔' => 'wo', '咦' => 'yi', '嗯' => 'en', '呗' => 'bei',
		'咔' => 'ka', '咪' => 'mi', '萌' => 'meng', '梗' => 'geng', '帧' => 'zhen', '噪' => 'zao',
		'霓' => 'ni', '胧' => 'long', '岚' => 'lan', '汐' => 'xi', '璃' => 'li', '樱' => 'ying',
		'柚' => 'you', '橘' => 'ju', '萤' => 'ying', '曜' => 'yao', '聆' => 'ling', '笺' => 'jian',
		'檐' => 'yan', '眸' => 'mou', '炫' => 'xuan', '魅' => 'mei', '莓' => 'mei', '茜' => 'qian',
		'琪' => 'qi', '琳' => 'lin', '璇' => 'xuan', '璐' => 'lu', '宸' => 'chen', '凛' => 'lin',
		'烬' => 'jin', '绯' => 'fei', '绮' => 'qi', '缈' => 'miao', '绾' => 'wan', '鸢' => 'yuan',
		'霁' => 'ji', '霄' => 'xiao', '澈' => 'che', '沐' => 'mu', '屿' => 'yu', '栀' => 'zhi',
		'柠' => 'ning', '棠' => 'tang', '酥' => 'su', '氪' => 'ke', '怼' => 'dui', '噜' => 'lu',
		'酱' => 'jiang', '哒' => 'da', '诶' => 'ei', '噢' => 'o', '哇' => 'wa', '呀' => 'ya',
		'啰' => 'luo', '啵' => 'bo', '嘟' => 'du', '啾' => 'jiu', '咻' => 'xiu', '咚' => 'dong',
		'铛' => 'dang', '哒' => 'da', '莓' => 'mei', '芙' => 'fu', '芷' => 'zhi', '芸' => 'yun',
		'茉' => 'mo', '茗' => 'ming', '芙' => 'fu', '薇' => 'wei', '萱' => 'xuan', '萤' => 'ying',
		'熠' => 'yi', '煜' => 'yu', '晖' => 'hui', '昕' => 'xin', '昀' => 'yun', '皓' => 'hao',
		'晏' => 'yan', '笙' => 'sheng', '筝' => 'zheng', '箫' => 'xiao', '弦' => 'xian', '韵' => 'yun',
	);

	private static function table() {
		if ( null !== self::$gb_table ) {
			return self::$gb_table;
		}
		self::$gb_table = array(
			array( 0xB0A1, 'a' ), array( 0xB0A3, 'ai' ), array( 0xB0B0, 'an' ), array( 0xB0B9, 'ang' ),
			array( 0xB0BC, 'ao' ), array( 0xB0C5, 'ba' ), array( 0xB0D7, 'bai' ), array( 0xB0DF, 'ban' ),
			array( 0xB0EE, 'bang' ), array( 0xB0FA, 'bao' ), array( 0xB1AD, 'bei' ), array( 0xB1BC, 'ben' ),
			array( 0xB1C0, 'beng' ), array( 0xB1C6, 'bi' ), array( 0xB1DE, 'bian' ), array( 0xB1EA, 'biao' ),
			array( 0xB1EE, 'bie' ), array( 0xB1F2, 'bin' ), array( 0xB1F8, 'bing' ), array( 0xB2A3, 'bo' ),
			array( 0xB2B8, 'bu' ), array( 0xB2C1, 'ca' ), array( 0xB2C2, 'cai' ), array( 0xB2CD, 'can' ),
			array( 0xB2D4, 'cang' ), array( 0xB2D9, 'cao' ), array( 0xB2DE, 'ce' ), array( 0xB2E3, 'ceng' ),
			array( 0xB2E5, 'cha' ), array( 0xB2F0, 'chai' ), array( 0xB2F3, 'chan' ), array( 0xB2FD, 'chang' ),
			array( 0xB3AC, 'chao' ), array( 0xB3B5, 'che' ), array( 0xB3BB, 'chen' ), array( 0xB3C5, 'cheng' ),
			array( 0xB3D4, 'chi' ), array( 0xB3E4, 'chong' ), array( 0xB3E9, 'chou' ), array( 0xB3F5, 'chu' ),
			array( 0xB4A7, 'chuai' ), array( 0xB4A8, 'chuan' ), array( 0xB4AF, 'chuang' ), array( 0xB4B5, 'chui' ),
			array( 0xB4BA, 'chun' ), array( 0xB4C1, 'chuo' ), array( 0xB4C3, 'ci' ), array( 0xB4CF, 'cong' ),
			array( 0xB4D5, 'cou' ), array( 0xB4D6, 'cu' ), array( 0xB4DA, 'cuan' ), array( 0xB4DD, 'cui' ),
			array( 0xB4E5, 'cun' ), array( 0xB4E8, 'cuo' ), array( 0xB4EE, 'da' ), array( 0xB4F4, 'dai' ),
			array( 0xB5A2, 'dan' ), array( 0xB5B1, 'dang' ), array( 0xB5B6, 'dao' ), array( 0xB5C2, 'de' ),
			array( 0xB5C5, 'deng' ), array( 0xB5CC, 'di' ), array( 0xB5DF, 'dian' ), array( 0xB5EF, 'diao' ),
			array( 0xB5F8, 'die' ), array( 0xB6A1, 'ding' ), array( 0xB6AA, 'diu' ), array( 0xB6AB, 'dong' ),
			array( 0xB6B5, 'dou' ), array( 0xB6BC, 'du' ), array( 0xB6CB, 'duan' ), array( 0xB6D1, 'dui' ),
			array( 0xB6D5, 'dun' ), array( 0xB6DE, 'duo' ), array( 0xB6EA, 'e' ), array( 0xB6F7, 'en' ),
			array( 0xB6F8, 'er' ), array( 0xB7A2, 'fa' ), array( 0xB7AA, 'fan' ), array( 0xB7BB, 'fang' ),
			array( 0xB7C6, 'fei' ), array( 0xB7D2, 'fen' ), array( 0xB7E1, 'feng' ), array( 0xB7F0, 'fo' ),
			array( 0xB7F1, 'fou' ), array( 0xB7F2, 'fu' ), array( 0xB8C1, 'ga' ), array( 0xB8C3, 'gai' ),
			array( 0xB8C9, 'gan' ), array( 0xB8D4, 'gang' ), array( 0xB8DD, 'gao' ), array( 0xB8E7, 'ge' ),
			array( 0xB8F8, 'gei' ), array( 0xB8F9, 'gen' ), array( 0xB8FB, 'geng' ), array( 0xB9A4, 'gong' ),
			array( 0xB9B3, 'gou' ), array( 0xB9BC, 'gu' ), array( 0xB9CE, 'gua' ), array( 0xB9D4, 'guai' ),
			array( 0xB9D7, 'guan' ), array( 0xB9E2, 'guang' ), array( 0xB9E5, 'gui' ), array( 0xB9F5, 'gun' ),
			array( 0xB9F8, 'guo' ), array( 0xB9FE, 'ha' ), array( 0xBAA1, 'hai' ), array( 0xBAA8, 'han' ),
			array( 0xBABB, 'hang' ), array( 0xBABE, 'hao' ), array( 0xBAC7, 'he' ), array( 0xBAD9, 'hei' ),
			array( 0xBADB, 'hen' ), array( 0xBADF, 'heng' ), array( 0xBAE4, 'hong' ), array( 0xBAED, 'hou' ),
			array( 0xBAF4, 'hu' ), array( 0xBBA8, 'hua' ), array( 0xBBB1, 'huai' ), array( 0xBBB6, 'huan' ),
			array( 0xBBC4, 'huang' ), array( 0xBBD2, 'hui' ), array( 0xBBE7, 'hun' ), array( 0xBBED, 'huo' ),
			array( 0xBBF7, 'ji' ), array( 0xBCCE, 'jia' ), array( 0xBCE1, 'jian' ), array( 0xBDAA, 'jiang' ),
			array( 0xBDB7, 'jiao' ), array( 0xBDD3, 'jie' ), array( 0xBDEE, 'jin' ), array( 0xBEA2, 'jing' ),
			array( 0xBEBB, 'jiong' ), array( 0xBEBD, 'jiu' ), array( 0xBECE, 'ju' ), array( 0xBEE7, 'juan' ),
			array( 0xBEEE, 'jue' ), array( 0xBEF8, 'jun' ), array( 0xBFA5, 'ka' ), array( 0xBFA9, 'kai' ),
			array( 0xBFAE, 'kan' ), array( 0xBFB4, 'kang' ), array( 0xBFBB, 'kao' ), array( 0xBFBF, 'ke' ),
			array( 0xBFCF, 'ken' ), array( 0xBFD3, 'keng' ), array( 0xBFD5, 'kong' ), array( 0xBFD9, 'kou' ),
			array( 0xBFDD, 'ku' ), array( 0xBFE4, 'kua' ), array( 0xBFE9, 'kuai' ), array( 0xBFED, 'kuan' ),
			array( 0xBFEF, 'kuang' ), array( 0xBFF7, 'kui' ), array( 0xC0A4, 'kun' ), array( 0xC0A8, 'kuo' ),
			array( 0xC0AC, 'la' ), array( 0xC0B3, 'lai' ), array( 0xC0B6, 'lan' ), array( 0xC0C5, 'lang' ),
			array( 0xC0CC, 'lao' ), array( 0xC0D5, 'le' ), array( 0xC0D7, 'lei' ), array( 0xC0E2, 'leng' ),
			array( 0xC0E5, 'li' ), array( 0xC1A9, 'lia' ), array( 0xC1AA, 'lian' ), array( 0xC1B8, 'liang' ),
			array( 0xC1C3, 'liao' ), array( 0xC1D0, 'lie' ), array( 0xC1D5, 'lin' ), array( 0xC1E1, 'ling' ),
			array( 0xC1EF, 'liu' ), array( 0xC1FA, 'long' ), array( 0xC2A5, 'lou' ), array( 0xC2AB, 'lu' ),
			array( 0xC2BF, 'lv' ), array( 0xC2CD, 'luan' ), array( 0xC2D3, 'lue' ), array( 0xC2D5, 'lun' ),
			array( 0xC2DC, 'luo' ), array( 0xC2E8, 'ma' ), array( 0xC2F1, 'mai' ), array( 0xC2F7, 'man' ),
			array( 0xC3A2, 'mang' ), array( 0xC3A8, 'mao' ), array( 0xC3B4, 'me' ), array( 0xC3B5, 'mei' ),
			array( 0xC3C5, 'men' ), array( 0xC3C8, 'meng' ), array( 0xC3D0, 'mi' ), array( 0xC3DE, 'mian' ),
			array( 0xC3E7, 'miao' ), array( 0xC3EF, 'mie' ), array( 0xC3F1, 'min' ), array( 0xC3F7, 'ming' ),
			array( 0xC3FD, 'miu' ), array( 0xC3FE, 'mo' ), array( 0xC4B1, 'mou' ), array( 0xC4B4, 'mu' ),
			array( 0xC4C3, 'na' ), array( 0xC4CA, 'nai' ), array( 0xC4CF, 'nan' ), array( 0xC4D2, 'nang' ),
			array( 0xC4D3, 'nao' ), array( 0xC4D8, 'ne' ), array( 0xC4D9, 'nei' ), array( 0xC4DB, 'nen' ),
			array( 0xC4DC, 'neng' ), array( 0xC4DD, 'ni' ), array( 0xC4E8, 'nian' ), array( 0xC4EF, 'niang' ),
			array( 0xC4F1, 'niao' ), array( 0xC4F3, 'nie' ), array( 0xC4FA, 'nin' ), array( 0xC4FB, 'ning' ),
			array( 0xC5A3, 'niu' ), array( 0xC5A7, 'nong' ), array( 0xC5AB, 'nu' ), array( 0xC5AE, 'nv' ),
			array( 0xC5AF, 'nuan' ), array( 0xC5B0, 'nue' ), array( 0xC5B2, 'nuo' ), array( 0xC5B6, 'o' ),
			array( 0xC5B7, 'ou' ), array( 0xC5BE, 'pa' ), array( 0xC5C4, 'pai' ), array( 0xC5CA, 'pan' ),
			array( 0xC5D2, 'pang' ), array( 0xC5D7, 'pao' ), array( 0xC5DE, 'pei' ), array( 0xC5E7, 'pen' ),
			array( 0xC5E9, 'peng' ), array( 0xC5F7, 'pi' ), array( 0xC6AA, 'pian' ), array( 0xC6AE, 'piao' ),
			array( 0xC6B2, 'pie' ), array( 0xC6B4, 'pin' ), array( 0xC6B9, 'ping' ), array( 0xC6C2, 'po' ),
			array( 0xC6CB, 'pu' ), array( 0xC6DA, 'qi' ), array( 0xC6FE, 'qia' ), array( 0xC7A3, 'qian' ),
			array( 0xC7B9, 'qiang' ), array( 0xC7C1, 'qiao' ), array( 0xC7D0, 'qie' ), array( 0xC7D5, 'qin' ),
			array( 0xC7E0, 'qing' ), array( 0xC7ED, 'qiong' ), array( 0xC7EF, 'qiu' ), array( 0xC7F7, 'qu' ),
			array( 0xC8A6, 'quan' ), array( 0xC8B1, 'que' ), array( 0xC8B9, 'qun' ), array( 0xC8BB, 'ran' ),
			array( 0xC8BF, 'rang' ), array( 0xC8C4, 'rao' ), array( 0xC8C7, 're' ), array( 0xC8C9, 'ren' ),
			array( 0xC8D3, 'reng' ), array( 0xC8D5, 'ri' ), array( 0xC8D6, 'rong' ), array( 0xC8E0, 'rou' ),
			array( 0xC8E3, 'ru' ), array( 0xC8ED, 'ruan' ), array( 0xC8EF, 'rui' ), array( 0xC8F2, 'run' ),
			array( 0xC8F4, 'ruo' ), array( 0xC8F6, 'sa' ), array( 0xC8F9, 'sai' ), array( 0xC8FD, 'san' ),
			array( 0xC9A3, 'sang' ), array( 0xC9A6, 'sao' ), array( 0xC9AA, 'se' ), array( 0xC9AD, 'sen' ),
			array( 0xC9AE, 'seng' ), array( 0xC9AF, 'sha' ), array( 0xC9B8, 'shai' ), array( 0xC9BA, 'shan' ),
			array( 0xC9CA, 'shang' ), array( 0xC9D2, 'shao' ), array( 0xC9DD, 'she' ), array( 0xC9E9, 'shen' ),
			array( 0xC9F9, 'sheng' ), array( 0xCAA6, 'shi' ), array( 0xCAD5, 'shou' ), array( 0xCADF, 'shu' ),
			array( 0xCBA2, 'shua' ), array( 0xCBA4, 'shuai' ), array( 0xCBA8, 'shuan' ), array( 0xCBAA, 'shuang' ),
			array( 0xCBAD, 'shui' ), array( 0xCBB1, 'shun' ), array( 0xCBB5, 'shuo' ), array( 0xCBB9, 'si' ),
			array( 0xCBC9, 'song' ), array( 0xCBD1, 'sou' ), array( 0xCBD4, 'su' ), array( 0xCBE1, 'suan' ),
			array( 0xCBE4, 'sui' ), array( 0xCBEF, 'sun' ), array( 0xCBF2, 'suo' ), array( 0xCBFA, 'ta' ),
			array( 0xCCA5, 'tai' ), array( 0xCCAE, 'tan' ), array( 0xCCC0, 'tang' ), array( 0xCCCD, 'tao' ),
			array( 0xCCD8, 'te' ), array( 0xCCD9, 'teng' ), array( 0xCCDD, 'ti' ), array( 0xCCEC, 'tian' ),
			array( 0xCCF4, 'tiao' ), array( 0xCCF9, 'tie' ), array( 0xCCFC, 'ting' ), array( 0xCDA8, 'tong' ),
			array( 0xCDB5, 'tou' ), array( 0xCDB9, 'tu' ), array( 0xCDC4, 'tuan' ), array( 0xCDC6, 'tui' ),
			array( 0xCDCC, 'tun' ), array( 0xCDCF, 'tuo' ), array( 0xCDDA, 'wa' ), array( 0xCDE1, 'wai' ),
			array( 0xCDE3, 'wan' ), array( 0xCDF4, 'wang' ), array( 0xCDFE, 'wei' ), array( 0xCEC1, 'wen' ),
			array( 0xCECB, 'weng' ), array( 0xCECE, 'wo' ), array( 0xCED7, 'wu' ), array( 0xCEF4, 'xi' ),
			array( 0xCFB9, 'xia' ), array( 0xCFC6, 'xian' ), array( 0xCFE0, 'xiang' ), array( 0xCFF4, 'xiao' ),
			array( 0xD0A8, 'xie' ), array( 0xD0BD, 'xin' ), array( 0xD0C7, 'xing' ), array( 0xD0D6, 'xiong' ),
			array( 0xD0DD, 'xiu' ), array( 0xD0E6, 'xu' ), array( 0xD0F9, 'xuan' ), array( 0xD1A5, 'xue' ),
			array( 0xD1AB, 'xun' ), array( 0xD1B9, 'ya' ), array( 0xD1C9, 'yan' ), array( 0xD1EA, 'yang' ),
			array( 0xD1FB, 'yao' ), array( 0xD2AC, 'ye' ), array( 0xD2BB, 'yi' ), array( 0xD2F0, 'yin' ),
			array( 0xD3A2, 'ying' ), array( 0xD3B4, 'yo' ), array( 0xD3B5, 'yong' ), array( 0xD3C4, 'you' ),
			array( 0xD3D9, 'yu' ), array( 0xD4A7, 'yuan' ), array( 0xD4BB, 'yue' ), array( 0xD4C5, 'yun' ),
			array( 0xD4D1, 'za' ), array( 0xD4D4, 'zai' ), array( 0xD4DB, 'zan' ), array( 0xD4DF, 'zang' ),
			array( 0xD4E2, 'zao' ), array( 0xD4F0, 'ze' ), array( 0xD4F4, 'zei' ), array( 0xD4F5, 'zen' ),
			array( 0xD4F6, 'zeng' ), array( 0xD4FA, 'zha' ), array( 0xD5AA, 'zhai' ), array( 0xD5B0, 'zhan' ),
			array( 0xD5C1, 'zhang' ), array( 0xD5D0, 'zhao' ), array( 0xD5DA, 'zhe' ), array( 0xD5E4, 'zhen' ),
			array( 0xD5F4, 'zheng' ), array( 0xD6A5, 'zhi' ), array( 0xD6D0, 'zhong' ), array( 0xD6DB, 'zhou' ),
			array( 0xD6E9, 'zhu' ), array( 0xD7A5, 'zhua' ), array( 0xD7A7, 'zhuai' ), array( 0xD7A8, 'zhuan' ),
			array( 0xD7AE, 'zhuang' ), array( 0xD7B5, 'zhui' ), array( 0xD7BB, 'zhun' ), array( 0xD7BD, 'zhuo' ),
			array( 0xD7C8, 'zi' ), array( 0xD7D7, 'zong' ), array( 0xD7DE, 'zou' ), array( 0xD7E2, 'zu' ),
			array( 0xD7EA, 'zuan' ), array( 0xD7EC, 'zui' ), array( 0xD7F0, 'zun' ), array( 0xD7F2, 'zuo' ),
		);
		return self::$gb_table;
	}

	private static function char_to_gb2312( $ch ) {
		if ( function_exists( 'iconv' ) ) {
			$bin = @iconv( 'UTF-8', 'GB2312//IGNORE', $ch );
			if ( is_string( $bin ) && 2 === strlen( $bin ) ) {
				return $bin;
			}
		}
		if ( function_exists( 'mb_convert_encoding' ) ) {
			$bin = @mb_convert_encoding( $ch, 'GBK', 'UTF-8' );
			if ( is_string( $bin ) && 2 === strlen( $bin ) ) {
				return $bin;
			}
		}
		return '';
	}

	private static function hanzi_to_pinyin( $ch ) {
		if ( isset( self::$extra[ $ch ] ) ) {
			return self::$extra[ $ch ];
		}
		$bin = self::char_to_gb2312( $ch );
		if ( 2 === strlen( $bin ) ) {
			$hi = ord( $bin[0] );
			$lo = ord( $bin[1] );
			if ( $hi >= 0xB0 && $hi <= 0xD7 && $lo >= 0xA1 && $lo <= 0xFE ) {
				$code = ( $hi << 8 ) | $lo;
				$table = self::table();
				$low = 0;
				$high = count( $table ) - 1;
				$ans = '';
				while ( $low <= $high ) {
					$mid = ( $low + $high ) >> 1;
					if ( $table[ $mid ][0] <= $code ) {
						$ans = $table[ $mid ][1];
						$low = $mid + 1;
					} else {
						$high = $mid - 1;
					}
				}
				if ( '' !== $ans ) {
					return $ans;
				}
			}
		}
		$hex = bin2hex( $ch );
		return 'u' . substr( $hex, -4 );
	}

	public static function slugify( $text, $max_len = 64, $fallback = 'post' ) {
		$text = trim( (string) $text );
		if ( '' === $text ) {
			return $fallback;
		}
		if ( function_exists( 'remove_accents' ) ) {
			$text = remove_accents( $text );
		}
		$chars = preg_split( '//u', $text, -1, PREG_SPLIT_NO_EMPTY );
		if ( ! is_array( $chars ) ) {
			return $fallback;
		}

		$tokens = array();
		$ascii_buf = '';
		foreach ( $chars as $ch ) {
			if ( preg_match( '/^[A-Za-z0-9]$/', $ch ) ) {
				$ascii_buf .= strtolower( $ch );
				continue;
			}
			if ( '' !== $ascii_buf ) {
				$tokens[] = $ascii_buf;
				$ascii_buf = '';
			}
			if ( preg_match( '/^[\x{4E00}-\x{9FFF}\x{3400}-\x{4DBF}]$/u', $ch ) ) {
				$tokens[] = self::hanzi_to_pinyin( $ch );
			}
		}
		if ( '' !== $ascii_buf ) {
			$tokens[] = $ascii_buf;
		}

		$slug = implode( '-', array_filter( $tokens, static function ( $t ) { return '' !== $t; } ) );
		$slug = preg_replace( '/[^a-z0-9-]+/', '', strtolower( $slug ) );
		$slug = preg_replace( '/-{2,}/', '-', (string) $slug );
		$slug = trim( (string) $slug, '-' );

		if ( $max_len > 0 && strlen( $slug ) > $max_len ) {
			$slug = rtrim( substr( $slug, 0, $max_len ), '-' );
		}
		return '' !== $slug ? $slug : $fallback;
	}

	public static function normalize_path( $path ) {
		$path = str_replace( '\\', '/', trim( (string) $path ) );
		$parts = array_filter( explode( '/', $path ), static function ( $seg ) {
			return '' !== $seg && '.' !== $seg && '..' !== $seg;
		} );
		if ( empty( $parts ) ) {
			return '/';
		}
		$clean = array();
		foreach ( $parts as $seg ) {
			if ( preg_match( '/^[A-Za-z0-9._-]+$/', $seg ) ) {
				$clean[] = $seg;
			} else {
				$clean[] = self::slugify( $seg, 64, 'dir' );
			}
		}
		return '/' . implode( '/', $clean );
	}
}
