import * as module0 from "@/server/actions/approval-queue.actions";
import * as module1 from "@/server/actions/attendance.actions";
import * as module2 from "@/server/actions/audit-logs.actions";
import * as module3 from "@/server/actions/bookings.actions";
import * as module4 from "@/server/actions/courses.actions";
import * as module5 from "@/server/actions/customer-support.actions";
import * as module6 from "@/server/actions/customers.actions";
import * as module7 from "@/server/actions/dashboard.actions";
import * as module8 from "@/server/actions/employee-visits.actions";
import * as module9 from "@/server/actions/facilities.actions";
import * as module10 from "@/server/actions/geocoding.actions";
import * as module11 from "@/server/actions/library-occupancy.actions";
import * as module12 from "@/server/actions/library-seat-types.actions";
import * as module13 from "@/server/actions/listing-changes.actions";
import * as module14 from "@/server/actions/marketing.actions";
import * as module15 from "@/server/actions/member-approvals.actions";
import * as module16 from "@/server/actions/membership-activation.actions";
import * as module17 from "@/server/actions/membership-plans.actions";
import * as module18 from "@/server/actions/menu.actions";
import * as module19 from "@/server/actions/notifications.actions";
import * as module20 from "@/server/actions/page-data.actions";
import * as module21 from "@/server/actions/partners.actions";
import * as module22 from "@/server/actions/payment-settings.actions";
import * as module23 from "@/server/actions/pending-payments.actions";
import * as module24 from "@/server/actions/promotions.actions";
import * as module25 from "@/server/actions/reviews.actions";
import * as module26 from "@/server/actions/service-interests.actions";
import * as module27 from "@/server/actions/staff-attendance.actions";
import * as module28 from "@/server/actions/subscriptions.actions";
import * as module29 from "@/server/actions/support.actions";
import * as module30 from "@/server/actions/teachers.actions";
import * as module31 from "@/server/actions/trainers.actions";
import * as module32 from "@/server/actions/users.actions";
import * as module33 from "@/server/actions/vendor-categories.actions";
import * as module34 from "@/server/actions/vendor-facilities.actions";
import * as module35 from "@/server/actions/vendor-media.actions";
import * as module36 from "@/server/actions/vendor-schedule.actions";
import * as module37 from "@/server/actions/vendor-verification.actions";
import * as module38 from "@/server/actions/vendors.actions";
import * as module39 from "@/server/actions/workspace.actions";
export const actions: Record<string, (...args: never[]) => Promise<unknown>> = {
  "approval-queue.actions.listApprovalQueue": module0.listApprovalQueue,
  "attendance.actions.checkInByCode": module1.checkInByCode,
  "attendance.actions.checkOutVisit": module1.checkOutVisit,
  "audit-logs.actions.listAuditLogs": module2.listAuditLogs,
  "bookings.actions.listVendorBookings": module3.listVendorBookings,
  "bookings.actions.listWorkspaceBookings": module3.listWorkspaceBookings,
  "bookings.actions.listBookingListingOptions": module3.listBookingListingOptions,
  "courses.actions.listSubjects": module4.listSubjects,
  "courses.actions.listCourses": module4.listCourses,
  "courses.actions.createCourse": module4.createCourse,
  "courses.actions.updateCourse": module4.updateCourse,
  "courses.actions.archiveCourse": module4.archiveCourse,
  "courses.actions.setCourseTeachers": module4.setCourseTeachers,
  "courses.actions.createLecture": module4.createLecture,
  "courses.actions.cancelLecture": module4.cancelLecture,
  "customer-support.actions.listCustomerSupportTickets": module5.listCustomerSupportTickets,
  "customer-support.actions.respondToCustomerTicket": module5.respondToCustomerTicket,
  "customers.actions.listCustomers": module6.listCustomers,
  "dashboard.actions.getDashboardMetrics": module7.getDashboardMetrics,
  "employee-visits.actions.getVisitState": module8.getVisitState,
  "employee-visits.actions.listInsideNow": module8.listInsideNow,
  "employee-visits.actions.listExpectedToday": module8.listExpectedToday,
  "facilities.actions.listFacilities": module9.listFacilities,
  "facilities.actions.listFacilitiesPage": module9.listFacilitiesPage,
  "facilities.actions.createFacility": module9.createFacility,
  "facilities.actions.updateFacility": module9.updateFacility,
  "facilities.actions.deactivateFacility": module9.deactivateFacility,
  "geocoding.actions.searchAddressAction": module10.searchAddressAction,
  "geocoding.actions.reverseGeocodeAction": module10.reverseGeocodeAction,
  "library-occupancy.actions.getLibraryOccupancy": module11.getLibraryOccupancy,
  "library-occupancy.actions.cancelLibraryBooking": module11.cancelLibraryBooking,
  "library-occupancy.actions.setLibrarySeatActive": module11.setLibrarySeatActive,
  "library-seat-types.actions.listLibrarySeatTypes": module12.listLibrarySeatTypes,
  "library-seat-types.actions.createLibrarySeatType": module12.createLibrarySeatType,
  "library-seat-types.actions.updateLibrarySeatType": module12.updateLibrarySeatType,
  "library-seat-types.actions.deleteLibrarySeatType": module12.deleteLibrarySeatType,
  "listing-changes.actions.listListingChanges": module13.listListingChanges,
  "listing-changes.actions.listListingRevisions": module13.listListingRevisions,
  "listing-changes.actions.submitListingRevision": module13.submitListingRevision,
  "listing-changes.actions.withdrawListingRevision": module13.withdrawListingRevision,
  "listing-changes.actions.reviseListingRevision": module13.reviseListingRevision,
  "listing-changes.actions.reopenListingRevisionForCorrection": module13.reopenListingRevisionForCorrection,
  "listing-changes.actions.reviewListingRevision": module13.reviewListingRevision,
  "listing-changes.actions.discardDraftChange": module13.discardDraftChange,
  "marketing.actions.previewMarketingAudience": module14.previewMarketingAudience,
  "marketing.actions.createMarketingCampaign": module14.createMarketingCampaign,
  "marketing.actions.cancelMarketingCampaign": module14.cancelMarketingCampaign,
  "member-approvals.actions.getMemberApprovals": module15.getMemberApprovals,
  "member-approvals.actions.setOutletApproval": module15.setOutletApproval,
  "member-approvals.actions.decideMemberApproval": module15.decideMemberApproval,
  "membership-activation.actions.reviewMembershipBooking": module16.reviewMembershipBooking,
  "membership-activation.actions.activateMembership": module16.activateMembership,
  "membership-activation.actions.listEmployeeConfirmations": module16.listEmployeeConfirmations,
  "membership-plans.actions.listMembershipPlans": module17.listMembershipPlans,
  "membership-plans.actions.createMembershipPlan": module17.createMembershipPlan,
  "membership-plans.actions.updateMembershipPlan": module17.updateMembershipPlan,
  "membership-plans.actions.archiveMembershipPlan": module17.archiveMembershipPlan,
  "menu.actions.listMenu": module18.listMenu,
  "menu.actions.createMenuCategory": module18.createMenuCategory,
  "menu.actions.deleteMenuCategory": module18.deleteMenuCategory,
  "menu.actions.createMenuItem": module18.createMenuItem,
  "menu.actions.updateMenuItem": module18.updateMenuItem,
  "menu.actions.deleteMenuItem": module18.deleteMenuItem,
  "notifications.actions.listPortalNotifications": module19.listPortalNotifications,
  "notifications.actions.markPortalNotificationRead": module19.markPortalNotificationRead,
  "page-data.actions.getRegistrationServices": module20.getRegistrationServices,
  "page-data.actions.getAccountOrganization": module20.getAccountOrganization,
  "page-data.actions.getPartnerServices": module20.getPartnerServices,
  "page-data.actions.getPartnerDetails": module20.getPartnerDetails,
  "page-data.actions.getVendorFacilities": module20.getVendorFacilities,
  "page-data.actions.getVendorPhotos": module20.getVendorPhotos,
  "page-data.actions.getMarketingPageData": module20.getMarketingPageData,
  "page-data.actions.getPromotionsPageData": module20.getPromotionsPageData,
  "page-data.actions.getHostedCheckout": module20.getHostedCheckout,
  "page-data.actions.getPartnerHistory": module20.getPartnerHistory,
  "page-data.actions.getAdminPaymentSettings": module20.getAdminPaymentSettings,
  "page-data.actions.getVendorProposalLabels": module20.getVendorProposalLabels,
  "partners.actions.listPartners": module21.listPartners,
  "partners.actions.getPartnerById": module21.getPartnerById,
  "partners.actions.listPartnerUsers": module21.listPartnerUsers,
  "partners.actions.listAllPartnerUsers": module21.listAllPartnerUsers,
  "partners.actions.createPartner": module21.createPartner,
  "partners.actions.updatePartner": module21.updatePartner,
  "partners.actions.setPartnerActive": module21.setPartnerActive,
  "partners.actions.createPartnerUser": module21.createPartnerUser,
  "partners.actions.setPartnerUserActive": module21.setPartnerUserActive,
  "partners.actions.updatePartnerUser": module21.updatePartnerUser,
  "partners.actions.setPartnerEmployeeOutlets": module21.setPartnerEmployeeOutlets,
  "partners.actions.reviewPartnerApplication": module21.reviewPartnerApplication,
  "payment-settings.actions.savePaymentSettings": module22.savePaymentSettings,
  "pending-payments.actions.listPendingPayments": module23.listPendingPayments,
  "promotions.actions.savePromotionalBanner": module24.savePromotionalBanner,
  "promotions.actions.deactivatePromotionalBanner": module24.deactivatePromotionalBanner,
  "reviews.actions.listReviews": module25.listReviews,
  "reviews.actions.replyToReview": module25.replyToReview,
  "reviews.actions.hideReview": module25.hideReview,
  "reviews.actions.deleteReview": module25.deleteReview,
  "reviews.actions.restoreReview": module25.restoreReview,
  "service-interests.actions.getServiceWaitlist": module26.getServiceWaitlist,
  "staff-attendance.actions.getMyAttendance": module27.getMyAttendance,
  "staff-attendance.actions.checkInStaff": module27.checkInStaff,
  "staff-attendance.actions.checkOutStaff": module27.checkOutStaff,
  "staff-attendance.actions.listStaffAttendance": module27.listStaffAttendance,
  "subscriptions.actions.listSubscriptions": module28.listSubscriptions,
  "subscriptions.actions.cancelSubscription": module28.cancelSubscription,
  "support.actions.listSupportTickets": module29.listSupportTickets,
  "support.actions.createSupportTicket": module29.createSupportTicket,
  "support.actions.resolveSupportTicket": module29.resolveSupportTicket,
  "teachers.actions.listTeachers": module30.listTeachers,
  "teachers.actions.createTeacher": module30.createTeacher,
  "teachers.actions.updateTeacher": module30.updateTeacher,
  "teachers.actions.deactivateTeacher": module30.deactivateTeacher,
  "trainers.actions.listTrainers": module31.listTrainers,
  "trainers.actions.listTrainerSpecializations": module31.listTrainerSpecializations,
  "trainers.actions.createTrainer": module31.createTrainer,
  "trainers.actions.updateTrainer": module31.updateTrainer,
  "trainers.actions.deactivateTrainer": module31.deactivateTrainer,
  "trainers.actions.setTrainerSpecializations": module31.setTrainerSpecializations,
  "trainers.actions.addTrainerPricing": module31.addTrainerPricing,
  "trainers.actions.deleteTrainerPricing": module31.deleteTrainerPricing,
  "trainers.actions.setTrainerAvailability": module31.setTrainerAvailability,
  "users.actions.createVendorAccount": module32.createVendorAccount,
  "users.actions.listUsers": module32.listUsers,
  "users.actions.getUserById": module32.getUserById,
  "users.actions.suspendUser": module32.suspendUser,
  "users.actions.activateUser": module32.activateUser,
  "vendor-categories.actions.listVendorCategories": module33.listVendorCategories,
  "vendor-categories.actions.listVendorCategoriesPage": module33.listVendorCategoriesPage,
  "vendor-categories.actions.createVendorCategory": module33.createVendorCategory,
  "vendor-categories.actions.updateVendorCategory": module33.updateVendorCategory,
  "vendor-categories.actions.deactivateVendorCategory": module33.deactivateVendorCategory,
  "vendor-facilities.actions.setVendorFacilities": module34.setVendorFacilities,
  "vendor-media.actions.uploadVendorMedia": module35.uploadVendorMedia,
  "vendor-media.actions.deleteVendorMedia": module35.deleteVendorMedia,
  "vendor-media.actions.setPrimaryVendorMedia": module35.setPrimaryVendorMedia,
  "vendor-schedule.actions.getVendorSchedule": module36.getVendorSchedule,
  "vendor-schedule.actions.updateVendorSchedule": module36.updateVendorSchedule,
  "vendor-verification.actions.uploadVerificationDocument": module37.uploadVerificationDocument,
  "vendor-verification.actions.reviewVerificationDocument": module37.reviewVerificationDocument,
  "vendor-verification.actions.getVerificationDocumentUrl": module37.getVerificationDocumentUrl,
  "vendors.actions.listVendors": module38.listVendors,
  "vendors.actions.listVendorsPage": module38.listVendorsPage,
  "vendors.actions.getVendorById": module38.getVendorById,
  "vendors.actions.createVendorDraft": module38.createVendorDraft,
  "vendors.actions.updateVendorProfile": module38.updateVendorProfile,
  "vendors.actions.updateVendorCapacity": module38.updateVendorCapacity,
  "vendors.actions.updateVendorAddress": module38.updateVendorAddress,
  "vendors.actions.submitVendorForReview": module38.submitVendorForReview,
  "vendors.actions.approveVendor": module38.approveVendor,
  "vendors.actions.rejectVendor": module38.rejectVendor,
  "vendors.actions.publishVendor": module38.publishVendor,
  "vendors.actions.suspendVendor": module38.suspendVendor,
  "vendors.actions.reviseRejectedVendor": module38.reviseRejectedVendor,
  "vendors.actions.requestListingReactivation": module38.requestListingReactivation,
  "vendors.actions.getListingReadiness": module38.getListingReadiness,
  "vendors.actions.reopenLegacyListing": module38.reopenLegacyListing,
  "workspace.actions.getWorkspaceSummary": module39.getWorkspaceSummary,
  "workspace.actions.getOwnerControlPanel": module39.getOwnerControlPanel,
  "workspace.actions.listWorkspaceAttendance": module39.listWorkspaceAttendance,
  "workspace.actions.listPaymentLedger": module39.listPaymentLedger,
  "workspace.actions.listPaymentListingOptions": module39.listPaymentListingOptions,
};
