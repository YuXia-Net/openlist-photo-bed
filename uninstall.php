<?php
if ( ! defined( 'WP_UNINSTALL_PLUGIN' ) ) {
	exit;
}

delete_option( 'opb_options' );
global $wpdb;
if ( isset( $wpdb ) ) {
	$wpdb->query( "DELETE FROM {$wpdb->options} WHERE option_name LIKE '_transient_opb_jwt_%' OR option_name LIKE '_transient_timeout_opb_jwt_%'" );
}
